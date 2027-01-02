"""StudyFlow HTTP application. Run with Python 3.11+."""

import hashlib
import hmac
import json
import math
import mimetypes
import os
import re
import secrets
import smtplib
import sqlite3
import threading
import time
from datetime import datetime, timedelta
from email.message import EmailMessage
from http.cookies import SimpleCookie
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from ai_service import get_provider
import google_auth
import phase3
import workflow_ai
import workflow_runs
import local_assistant
from pwa_icons import ICONS
import base64

ROOT = Path(__file__).resolve().parent
if (ROOT / ".env").exists():
    for line in (ROOT / ".env").read_text().splitlines():
        if "=" in line and not line.lstrip().startswith("#"):
            k, v = line.split("=", 1)
            os.environ.setdefault(k.strip(), v.strip())
DB = Path(os.getenv("STUDYFLOW_DB", str(ROOT / "studyflow.sqlite3")))
if not DB.is_absolute():
    DB = ROOT / DB
FIELDS = {
    "semesters": {"title", "start", "end"},
    "courses": {"title", "color", "credits", "teacher", "semester", "semester_id"},
    "tasks": {
        "title",
        "course_id",
        "kind",
        "priority",
        "due",
        "duration",
        "actual",
        "status",
        "tags",
        "recurrence",
        "parent_id",
        "dependency_id",
        "archived",
        "submission",
    },
    "events": {"title", "course_id", "task_id", "kind", "start", "end", "recurrence"},
    "habits": {"title", "target", "cadence"},
    "habit_logs": {"habit_id", "day", "count"},
    "notes": {"title", "course_id", "task_id", "body", "tags", "pinned"},
    "focus_sessions": {"task_id", "minutes", "started"},
    "goals": {"title", "target", "progress"},
    "notifications": {"read"},
}
REFERENCES = {
    "course_id": "courses",
    "task_id": "tasks",
    "parent_id": "tasks",
    "dependency_id": "tasks",
    "habit_id": "habits",
    "semester_id": "semesters",
}
ENUMS = {
    "submission": {"Not submitted", "Submitted", "Returned"},
    "priority": {"Low", "Medium", "High"},
    "status": {"To do", "In progress", "Done"},
    "kind": {"Task", "Assignment", "Exam", "Class", "Study", "Personal"},
    "cadence": {"Daily", "Weekly"},
    "recurrence": {"", "Daily", "Weekly"},
}


class ClosingConnection(sqlite3.Connection):
    def __exit__(self, *args):
        try:
            return super().__exit__(*args)
        finally:
            self.close()


def conn():
    c = sqlite3.connect(DB, timeout=10, factory=ClosingConnection)
    c.row_factory = sqlite3.Row
    c.execute("PRAGMA foreign_keys=ON")
    return c


def migrate():
    DB.parent.mkdir(parents=True, exist_ok=True)
    with conn() as c:
        c.execute("PRAGMA journal_mode=WAL")
        c.execute(
            "CREATE TABLE IF NOT EXISTS schema_migrations(version INTEGER PRIMARY KEY)"
        )
        for f in sorted((ROOT / "migrations").glob("*.sql")):
            n = int(f.name.split("_")[0])
            if not c.execute(
                "SELECT 1 FROM schema_migrations WHERE version=?", (n,)
            ).fetchone():
                c.executescript(
                    "BEGIN;\n"
                    + f.read_text()
                    + f"\nINSERT INTO schema_migrations VALUES({n});\nCOMMIT;"
                )


def pw_hash(p, salt=None):
    salt = salt or secrets.token_hex(16)
    return (
        salt
        + ":"
        + hashlib.scrypt(p.encode(), salt=bytes.fromhex(salt), n=16384, r=8, p=1).hex()
    )


def verify(p, h):
    try:
        return hmac.compare_digest(pw_hash(p, h.split(":")[0]), h)
    except (ValueError, TypeError):
        return False


def digest(s):
    return hashlib.sha256(s.encode()).hexdigest()


def stamp(c=None, uid=None):
    zone = None
    if c and uid:
        prefs = json.loads(
            c.execute(
                "SELECT preferences FROM profiles WHERE user_id=?", (uid,)
            ).fetchone()[0]
        )
        try:
            zone = ZoneInfo(prefs.get("timezone", ""))
        except (ValueError, ZoneInfoNotFoundError):
            pass
    return datetime.now(zone).replace(tzinfo=None).isoformat(timespec="minutes")


def session(c, uid):
    raw = secrets.token_urlsafe(32)
    c.execute(
        "INSERT INTO sessions VALUES(?,?,?)",
        (digest(raw), uid, int(time.time()) + 86400 * 14),
    )
    return raw


def validate(c, uid, table, data, ident=None):
    if not isinstance(data, dict) or set(data) - FIELDS[table]:
        raise ValueError("Unexpected fields")
    for k, v in data.items():
        if isinstance(v, (dict, list)) or v is None and k not in REFERENCES:
            raise ValueError("Invalid " + k)
        if k == "title" and (not isinstance(v, str) or len(v) > 200):
            raise ValueError("Title must be at most 200 characters")
        if k in REFERENCES and v not in (None, ""):
            if not c.execute(
                f"SELECT 1 FROM {REFERENCES[k]} WHERE id=? AND user_id=?", (v, uid)
            ).fetchone():
                raise ValueError("Invalid linked record")
            if REFERENCES[k] == table and v == ident:
                raise ValueError("A record cannot reference itself")
        if k in ENUMS and v not in ENUMS[k]:
            raise ValueError("Invalid " + k)
        if isinstance(v, str) and len(v) > 100000:
            raise ValueError("Field too long")
        if k in {
            "duration",
            "actual",
            "target",
            "progress",
            "minutes",
            "credits",
            "read",
            "pinned",
            "archived",
            "count",
        }:
            if (
                not isinstance(v, (int, float))
                or not math.isfinite(v)
                or v < 0
                or (k in {"target", "minutes", "count"} and v <= 0)
            ):
                raise ValueError("Invalid " + k)
        if k in {"due", "start", "end", "started", "day"} and v:
            try:
                datetime.fromisoformat(v)
            except (ValueError, TypeError):
                raise ValueError("Invalid date")
        if k == "color" and not re.fullmatch(r"#[0-9a-fA-F]{6}", str(v)):
            raise ValueError("Invalid color")
    if "title" in data and not str(data["title"]).strip():
        raise ValueError("Title is required")
    if (
        table == "semesters"
        and data.get("start")
        and data.get("end")
        and data["end"] < data["start"]
    ):
        raise ValueError("Semester end must follow its start")
    if table == "tasks" and ident and data.get("dependency_id"):
        cursor = data["dependency_id"]
        seen = {ident}
        while cursor:
            if cursor in seen:
                raise ValueError("Circular task dependency")
            seen.add(cursor)
            row = c.execute(
                "SELECT dependency_id FROM tasks WHERE id=? AND user_id=?",
                (cursor, uid),
            ).fetchone()
            cursor = row[0] if row else None
    if table == "events":
        old = (
            c.execute(
                "SELECT * FROM events WHERE id=? AND user_id=?", (ident, uid)
            ).fetchone()
            if ident
            else None
        )
        start = data.get("start", old["start"] if old else "")
        end = data.get("end", old["end"] if old else "")
        if not start or not end or end <= start:
            raise ValueError("End must be after start")
        recurrence = data.get("recurrence", old["recurrence"] if old else "")
        if recurrence and datetime.fromisoformat(end) - datetime.fromisoformat(
            start
        ) > timedelta(days=1):
            raise ValueError("Recurring events must be at most 24 hours long")
        for other in c.execute(
            "SELECT * FROM events WHERE user_id=? AND id!=?", (uid, ident or 0)
        ):
            if events_overlap(
                start,
                end,
                recurrence,
                other["start"],
                other["end"],
                other["recurrence"],
            ):
                raise ValueError("Schedule conflict with " + other["title"])


def events_overlap(a, b, ar, c, d, cr):
    a, b, c, d = map(datetime.fromisoformat, (a, b, c, d))
    if not ar and not cr:
        return a < d and b > c
    periods = {"Daily": 1, "Weekly": 7}

    def near(start, end, rec, point):
        if not rec:
            return [(start, end)]
        step = timedelta(days=periods[rec])
        n = max(0, (point - start) // step)
        return [(start + step * i, end + step * i) for i in range(max(0, n - 1), n + 3)]

    # Both series repeat on a seven-day cycle after the later start.
    point = max(a, c)
    if ar and cr:
        aa = near(a, b, ar, point)
        cc = near(c, d, cr, point)
        aa += [(x + timedelta(days=7), y + timedelta(days=7)) for x, y in aa]
        cc += [(x + timedelta(days=7), y + timedelta(days=7)) for x, y in cc]
    elif ar:
        aa = near(a, b, ar, c)
        cc = [(c, d)]
    else:
        aa = [(a, b)]
        cc = near(c, d, cr, a)
    return any(x < v and y > u for x, y in aa for u, v in cc)


def spawn_recurrence(c, uid, ident):
    row = c.execute(
        "SELECT * FROM tasks WHERE id=? AND user_id=?", (ident, uid)
    ).fetchone()
    if not row or not row["recurrence"] or row["recurrence_next_id"]:
        return
    fields = [
        "course_id",
        "title",
        "kind",
        "priority",
        "duration",
        "tags",
        "recurrence",
        "parent_id",
    ]
    values = [row[k] for k in fields]
    due = ""
    if row["due"]:
        due = (
            datetime.fromisoformat(row["due"])
            + timedelta(days=1 if row["recurrence"] == "Daily" else 7)
        ).isoformat(timespec="minutes")
    next_id = c.execute(
        "INSERT INTO tasks(user_id,"
        + ",".join(fields)
        + ",due) VALUES("
        + ",".join("?" for _ in range(len(fields) + 2))
        + ")",
        (uid, *values, due),
    ).lastrowid
    c.execute("UPDATE tasks SET recurrence_next_id=? WHERE id=?", (next_id, ident))


def reminders(c, uid):
    prefs = json.loads(
        c.execute(
            "SELECT preferences FROM profiles WHERE user_id=?", (uid,)
        ).fetchone()[0]
    )
    if prefs.get("reminders", True) is False:
        return
    now = datetime.fromisoformat(stamp(c, uid))
    limit = (now + timedelta(days=2)).isoformat(timespec="minutes")
    for r in c.execute(
        "SELECT id,title FROM tasks WHERE user_id=? AND due!='' AND due<=? AND status!='Done' AND archived=0",
        (uid, limit),
    ):
        c.execute(
            "INSERT OR IGNORE INTO notifications(user_id,title,source) VALUES(?,?,?)",
            (uid, "Deadline approaching: " + r["title"], "task:" + str(r["id"])),
        )
    horizon = now + timedelta(hours=24)
    for r in c.execute(
        "SELECT id,title,kind,start,recurrence FROM events WHERE user_id=?", (uid,)
    ):
        start = datetime.fromisoformat(r["start"])
        if r["recurrence"]:
            step = timedelta(days=1 if r["recurrence"] == "Daily" else 7)
            if start < now:
                start += step * max(0, (now - start) // step)
            if start < now:
                start += step
        if now <= start <= horizon:
            source = "event:" + str(r["id"]) + ":" + start.date().isoformat()
            c.execute(
                "INSERT OR IGNORE INTO notifications(user_id,title,source) VALUES(?,?,?)",
                (uid, r["kind"] + " soon: " + r["title"], source),
            )
    if prefs.get("habitReminders"):
        day = now.date().isoformat()
        for r in c.execute(
            "SELECT id,title,cadence FROM habits WHERE user_id=?", (uid,)
        ):
            if (
                r["cadence"] == "Daily"
                and not c.execute(
                    "SELECT 1 FROM habit_logs WHERE habit_id=? AND day=?",
                    (r["id"], day),
                ).fetchone()
            ):
                c.execute(
                    "INSERT OR IGNORE INTO notifications(user_id,title,source) VALUES(?,?,?)",
                    (
                        uid,
                        "Habit check-in: " + r["title"],
                        "habit:" + str(r["id"]) + ":" + day,
                    ),
                )


def state(c, uid):
    phase3.visit(c, uid)
    reminders(c, uid)
    p = dict(
        c.execute(
            "SELECT p.*,u.email,u.demo,u.password_enabled,u.is_admin,EXISTS(SELECT 1 FROM google_identities g WHERE g.user_id=u.id) AS google_linked FROM profiles p JOIN users u ON u.id=p.user_id WHERE p.user_id=?",
            (uid,),
        ).fetchone()
    )
    p["preferences"] = json.loads(p["preferences"])
    result = {"profile": p, "ai_configured": bool(os.getenv("AI_API_KEY")),
              "google_configured": google_auth.configured()}
    result["achievements"] = phase3.achievements(c, uid)
    for table in list(FIELDS) + ["note_history", "ai_interactions", "task_activity"]:
        result[table] = [
            dict(r)
            for r in c.execute(
                f"SELECT * FROM {table} WHERE user_id=? ORDER BY id DESC", (uid,)
            )
        ]
    return result


def ai_call(c, uid, prompt):
    if not os.getenv("AI_API_KEY"):
        raise ValueError("AI is not configured. Set AI_API_KEY on the server.")
    context = state(c, uid)
    for key in (
        "profile",
        "notes",
        "note_history",
        "ai_interactions",
        "notifications",
        "habit_logs",
        "task_activity",
        "achievements",
    ):
        context.pop(key, None)
    c.commit()  # Release the SQLite write lock before the network request.
    out = get_provider().generate(prompt, context)
    c.execute(
        "INSERT INTO ai_interactions(user_id,prompt,response) VALUES(?,?,?)",
        (uid, prompt, json.dumps(out)),
    )
    return out


attempts = {}
lock = threading.Lock()


class Handler(BaseHTTPRequestHandler):
    server_version = "StudyFlow"

    def reply(self, status, obj, cookie=None, headers=()):
        if status == 200 and getattr(self, "_db", None):
            self._db.commit()
        b = json.dumps(obj).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Cache-Control", "no-store")
        if cookie is not None:
            secure = "; Secure" if os.getenv("COOKIE_SECURE") == "1" else ""
            self.send_header(
                "Set-Cookie",
                f"sf_session={cookie}; HttpOnly; SameSite=Lax; Path=/; Max-Age={1209600 if cookie else 0}"
                + secure,
            )
        for key, value in headers:
            self.send_header(key, value)
        self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()
        self.wfile.write(b)

    def end_headers(self):
        self.send_header(
            "Content-Security-Policy",
            "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
        )
        self.send_header("Referrer-Policy", "same-origin")
        self.send_header("X-Content-Type-Options", "nosniff")
        super().end_headers()

    def user(self, c):
        try:
            cookie = SimpleCookie(self.headers.get("Cookie", ""))
            raw = cookie["sf_session"].value
            row = c.execute(
                "SELECT s.user_id FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token=? AND s.expires>? AND u.demo=0",
                (digest(raw), int(time.time())),
            ).fetchone()
            return row[0] if row else None
        except Exception:
            return None

    def oauth_cookie(self, state="", age=600):
        secure = "; Secure" if os.getenv("COOKIE_SECURE") == "1" else ""
        return (f"sf_oauth={state}; HttpOnly; SameSite=Lax; Path=/auth/google; "
                f"Max-Age={age}" + secure)

    def session_cookie(self, token):
        secure = "; Secure" if os.getenv("COOKIE_SECURE") == "1" else ""
        return (f"sf_session={token}; HttpOnly; SameSite=Lax; Path=/; "
                f"Max-Age=1209600{secure}")

    def redirect(self, location, cookies=()):
        self.send_response(302)
        self.send_header("Location", location)
        self.send_header("Cache-Control", "no-store")
        self.send_header("Referrer-Policy", "no-referrer")
        for cookie in cookies:
            self.send_header("Set-Cookie", cookie)
        self.end_headers()

    def start_google(self, c, link_hash=None):
        state, verifier, url = google_auth.new_authorization()
        c.execute("DELETE FROM oauth_flows WHERE expires<=?", (int(time.time()),))
        c.execute("INSERT INTO oauth_flows VALUES(?,?,?,?)",
                  (digest(state), verifier, link_hash, int(time.time()) + 600))
        c.commit()
        return state, url

    def google_callback(self):
        clear = self.oauth_cookie("", 0)
        def fail(reason="failed"):
            return self.redirect("/?google_error=" + reason, [clear])
        if not google_auth.configured():
            return fail("unavailable")
        query = parse_qs(urlparse(self.path).query)
        if query.get("error", [""])[0] == "access_denied":
            return fail("cancelled")
        state_value = query.get("state", [""])[0]
        code = query.get("code", [""])[0]
        try:
            cookie_state = SimpleCookie(self.headers.get("Cookie", ""))["sf_oauth"].value
        except (KeyError, ValueError):
            return fail("state")
        if not re.fullmatch(r"[A-Za-z0-9_-]{43}", state_value) or not hmac.compare_digest(
            state_value.encode(), cookie_state.encode()
        ):
            return fail("state")
        with conn() as c:
            flow = c.execute(
                "SELECT * FROM oauth_flows WHERE state_hash=? AND expires>?",
                (digest(state_value), int(time.time())),
            ).fetchone()
            if not flow:
                return fail("state")
            # Claim the flow before making any outbound request.
            claimed = c.execute("DELETE FROM oauth_flows WHERE state_hash=?",
                                (digest(state_value),)).rowcount
            c.commit()
            if not claimed or not code:
                return fail("state")
        try:
            info = google_auth.fetch_identity(code, flow["verifier"])
            email = info["email"].strip().lower()
            if len(email) > 254 or not re.fullmatch(r"[^\s@]+@[^\s@]+\.[^\s@]+", email):
                return fail()
            with conn() as c:
                linked = c.execute("SELECT user_id FROM google_identities WHERE subject=?",
                                   (info["sub"],)).fetchone()
                if flow["link_session_hash"]:
                    row = c.execute(
                        "SELECT u.id,u.email FROM sessions s JOIN users u ON u.id=s.user_id "
                        "WHERE s.token=? AND s.expires>? AND u.demo=0",
                        (flow["link_session_hash"], int(time.time())),
                    ).fetchone()
                    if not row or row["email"].lower() != email or (linked and linked[0] != row["id"]):
                        return fail("link_mismatch")
                    existing = c.execute("SELECT subject FROM google_identities WHERE user_id=?",
                                         (row["id"],)).fetchone()
                    if existing and existing[0] != info["sub"]:
                        return fail("link_mismatch")
                    c.execute("INSERT OR IGNORE INTO google_identities VALUES(?,?)",
                              (info["sub"], row["id"]))
                    c.execute("DELETE FROM sessions WHERE token=?", (flow["link_session_hash"],))
                    token = session(c, row["id"])
                    c.commit()
                    return self.redirect("/?google=linked", [clear, self.session_cookie(token)])
                if linked:
                    uid = linked[0]
                else:
                    if c.execute("SELECT 1 FROM users WHERE email=?", (email,)).fetchone():
                        return fail("link_required")
                    name = str(info.get("name") or email.split("@")[0]).strip()[:80]
                    uid = c.execute(
                        "INSERT INTO users(email,password,password_enabled) VALUES(?,?,0)",
                        (email, pw_hash(secrets.token_urlsafe(48))),
                    ).lastrowid
                    c.execute("INSERT INTO profiles(user_id,name) VALUES(?,?)", (uid, name))
                    c.execute("INSERT INTO google_identities VALUES(?,?)", (info["sub"], uid))
                token = session(c, uid)
                c.commit()
            return self.redirect("/?google=success", [clear, self.session_cookie(token)])
        except (OSError, ValueError, sqlite3.Error) as exc:
            # Do not log URLs, tokens, codes, credentials or response bodies.
            print("Google sign-in failed:", type(exc).__name__,
                  "HTTP status:", getattr(exc, "code", "none"), flush=True)
            return fail("provider")

    def do_GET(self):
        path = urlparse(self.path).path
        if path == "/api/auth-config":
            return self.reply(200, {"google_configured": google_auth.configured()})
        if path == "/auth/google/start":
            if not google_auth.configured():
                return self.redirect("/?google_error=unavailable")
            with lock:
                hits = attempts.setdefault(("google", self.client_address[0]), [])
                hits[:] = [t for t in hits if t > time.time() - 60]
                if len(hits) >= 20:
                    return self.reply(429, {"error": "Too many attempts. Try again in a minute."})
                hits.append(time.time())
            with conn() as c:
                state_value, url = self.start_google(c)
            return self.redirect(url, [self.oauth_cookie(state_value)])
        if path == "/auth/google/callback":
            return self.google_callback()
        if path.startswith("/api/"):
            with conn() as c:
                self._db = c
                uid = self.user(c)
                if not uid:
                    return self.reply(401, {"error": "Sign in required"})
                if path == "/api/state":
                    return self.reply(200, state(c, uid))
                if path == "/api/workflow/runs":
                    return self.reply(200, workflow_runs.dashboard(c, uid, datetime.fromisoformat(stamp(c, uid))))
                if path.startswith("/api/workflow/runs/"):
                    try:
                        ident = int(path.rsplit("/", 1)[1])
                        result = workflow_runs.detail(c, uid, ident, datetime.fromisoformat(stamp(c, uid)))
                    except (ValueError, TypeError):
                        return self.reply(404, {"error": "Workflow not found."})
                    return self.reply(200, result)
                if path == "/api/weekly-report":
                    return self.reply(200, phase3.weekly(c, uid, stamp(c, uid)))
                if path == "/api/admin":
                    if not c.execute("SELECT is_admin FROM users WHERE id=?", (uid,)).fetchone()[0]:
                        return self.reply(403, {"error": "Administrator access required"})
                    return self.reply(200, phase3.admin_metrics(c))
                if path == "/api/export":
                    return self.reply(200, state(c, uid))
                return self.reply(404, {"error": "Not found"})
        root = ROOT / "static"
        if path in ("/", "/index.html"):
            with conn() as c:
                phase3.page_view(c)
        if path in ("/icon-192.png", "/icon-512.png"):
            data = base64.b64decode(ICONS[int(path[6:9])])
            self.send_response(200)
            self.send_header("Content-Type", "image/png")
            self.send_header("X-Content-Type-Options", "nosniff")
            self.end_headers()
            self.wfile.write(data)
            return
        f = (root / path.lstrip("/")).resolve()
        if path == "/":
            f = root / "index.html"
        if not f.is_relative_to(root) or not f.is_file():
            self.send_error(404)
            return
        data = f.read_bytes()
        self.send_response(200)
        self.send_header(
            "Content-Type",
            {".webmanifest": "application/manifest+json", ".mjs": "text/javascript", ".js": "text/javascript"}.get(f.suffix)
            or mimetypes.guess_type(str(f))[0] or "application/octet-stream",
        )
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("X-Frame-Options", "DENY")
        self.end_headers()
        self.wfile.write(data)

    def do_POST(self):
        path = urlparse(self.path).path
        origin = self.headers.get("Origin")
        if origin and urlparse(origin).netloc != self.headers.get("Host"):
            return self.reply(403, {"error": "Invalid origin"})
        if self.headers.get("Content-Type", "").split(";")[0] != "application/json":
            return self.reply(415, {"error": "JSON required"})
        try:
            n = int(self.headers.get("Content-Length", "0"))
            if n < 0 or n > 150000:
                return self.reply(413, {"error": "Request too large"})
            d = json.loads(self.rfile.read(n) or b"{}")
            if not isinstance(d, dict):
                raise ValueError("Invalid request")
            with conn() as c:
                self._db = c
                uid = self.user(c)
                if path == "/api/demo":
                    return self.reply(410, {"error": "Demo workspaces are no longer available."})
                if path in {
                    "/api/register",
                    "/api/login",
                    "/api/recover",
                    "/api/reset",
                }:
                    ip = ("auth", self.client_address[0])
                    with lock:
                        hits = attempts.setdefault(ip, [])
                        hits[:] = [t for t in hits if t > time.time() - 60]
                        if len(hits) >= 20:
                            return self.reply(
                                429,
                                {"error": "Too many attempts. Try again in a minute."},
                            )
                        hits.append(time.time())
                    email = str(d.get("email", "")).strip().lower()
                    password = str(d.get("password", ""))
                    if path == "/api/recover":
                        if not os.getenv("SMTP_HOST") or not os.getenv("MAIL_FROM"):
                            raise ValueError(
                                "Password recovery email is not configured on this server."
                            )
                        row = c.execute(
                            "SELECT id FROM users WHERE email=? AND demo=0", (email,)
                        ).fetchone()
                        if row:
                            raw = secrets.token_urlsafe(32)
                            c.execute(
                                "INSERT INTO resets VALUES(?,?,?)",
                                (digest(raw), row[0], int(time.time()) + 1800),
                            )
                            msg = EmailMessage()
                            msg["From"] = os.environ["MAIL_FROM"]
                            msg["To"] = email
                            msg["Subject"] = "Reset your StudyFlow password"
                            msg.set_content(
                                "Reset your password within 30 minutes: "
                                + os.getenv("PUBLIC_URL", "http://127.0.0.1:8000")
                                + "/?reset="
                                + raw
                            )
                            c.commit()
                            with smtplib.SMTP(
                                os.environ["SMTP_HOST"],
                                int(os.getenv("SMTP_PORT", "587")),
                                timeout=10,
                            ) as s:
                                s.starttls()
                                if os.getenv("SMTP_USER"):
                                    s.login(
                                        os.environ["SMTP_USER"],
                                        os.getenv("SMTP_PASSWORD", ""),
                                    )
                                s.send_message(msg)
                        return self.reply(
                            200,
                            {
                                "message": "If the account exists, a reset email has been sent."
                            },
                        )
                    if path == "/api/reset":
                        if len(password) < 10 or len(password) > 128:
                            raise ValueError("Password must be 10–128 characters")
                        row = c.execute(
                            "SELECT user_id FROM resets WHERE token=? AND expires>?",
                            (digest(str(d.get("token", ""))), int(time.time())),
                        ).fetchone()
                        if not row:
                            raise ValueError("Invalid or expired reset link")
                        c.execute(
                            "UPDATE users SET password=?,password_enabled=1 WHERE id=?",
                            (pw_hash(password), row[0]),
                        )
                        c.execute("DELETE FROM resets WHERE user_id=?", (row[0],))
                        c.execute("DELETE FROM sessions WHERE user_id=?", (row[0],))
                        return self.reply(
                            200, {"message": "Password updated. Please sign in."}
                        )
                    if (
                        not re.fullmatch(r"[^\s@]+@[^\s@]+\.[^\s@]+", email)
                        or len(email) > 254
                    ):
                        raise ValueError("Enter a valid email")
                    if path == "/api/register":
                        if len(password) < 10 or len(password) > 128:
                            raise ValueError("Password must be 10–128 characters")
                        name = str(d.get("name", "")).strip()[:80]
                        if not name:
                            raise ValueError("Name is required")
                        uid = c.execute(
                            "INSERT INTO users(email,password) VALUES(?,?)",
                            (email, pw_hash(password)),
                        ).lastrowid
                        c.execute(
                            "INSERT INTO profiles(user_id,name) VALUES(?,?)",
                            (uid, name),
                        )
                    else:
                        row = c.execute(
                            "SELECT * FROM users WHERE email=? AND demo=0", (email,)
                        ).fetchone()
                        if (
                            not row
                            or len(password) > 128
                            or not verify(password, row["password"])
                        ):
                            return self.reply(
                                401, {"error": "Invalid email or password"}
                            )
                        uid = row["id"]
                    token = session(c, uid)
                    return self.reply(200, state(c, uid), token)
                if not uid:
                    return self.reply(401, {"error": "Sign in required"})
                if path == "/api/weekly-report":
                    report = phase3.weekly(c, uid, stamp(c, uid))
                    if report["report"]:
                        return self.reply(200, report)
                    if not os.getenv("AI_API_KEY"):
                        raise ValueError("AI is not configured on this server.")
                    with lock:
                        hits = attempts.setdefault(("weekly", uid), [])
                        hits[:] = [t for t in hits if t > time.time() - 60]
                        if hits:
                            return self.reply(429, {"error": "Please wait a minute before trying again."})
                        hits.append(time.time())
                    c.commit()
                    output = get_provider().generate(
                        "Write a concise weekly study reflection with practical suggestions based only on these metrics. Return an empty tasks array.",
                        {"week_start": report["week_start"], "metrics": report["metrics"]},
                    )["answer"]
                    c.execute("INSERT OR IGNORE INTO weekly_reports(user_id,week_start,report) VALUES(?,?,?)",
                              (uid, report["week_start"], output))
                    return self.reply(200, phase3.weekly(c, uid, stamp(c, uid)))
                if path == "/api/google/link":
                    if not google_auth.configured():
                        raise ValueError("Google sign-in is not configured")
                    row = c.execute("SELECT demo FROM users WHERE id=?", (uid,)).fetchone()
                    if row[0]:
                        raise ValueError("Sign in to a personal account first")
                    raw = SimpleCookie(self.headers.get("Cookie", ""))["sf_session"].value
                    state_value, url = self.start_google(c, digest(raw))
                    return self.reply(200, {"url": url},
                                      headers=[("Set-Cookie", self.oauth_cookie(state_value))])
                if path == "/api/logout":
                    raw = SimpleCookie(self.headers.get("Cookie", ""))[
                        "sf_session"
                    ].value
                    c.execute("DELETE FROM sessions WHERE token=?", (digest(raw),))
                    return self.reply(200, {"ok": True}, "")
                if path == "/api/onboard":
                    name = str(d.get("name", "")).strip()[:80]
                    university = str(d.get("university", "")).strip()[:200]
                    semester = str(d.get("semester", "")).strip()[:100]
                    prefs = d.get("preferences", {})
                    if (
                        not name
                        or not university
                        or not semester
                        or not isinstance(prefs, dict)
                    ):
                        raise ValueError("Complete your profile first")
                    if prefs.get("until", "") <= prefs.get("from", ""):
                        raise ValueError("Available hours must end after they start")
                    if len(json.dumps(prefs)) > 4000:
                        raise ValueError("Invalid preferences")
                    if prefs.get("timezone"):
                        try:
                            ZoneInfo(prefs["timezone"])
                        except (ValueError, TypeError, ZoneInfoNotFoundError):
                            raise ValueError("Invalid timezone")
                    c.execute(
                        "UPDATE profiles SET name=?,university=?,semester=?,preferences=? WHERE user_id=?",
                        (name, university, semester, json.dumps(prefs), uid),
                    )
                    row = c.execute(
                        "SELECT id FROM semesters WHERE user_id=? AND title=?",
                        (uid, semester),
                    ).fetchone()
                    sem = (
                        row[0]
                        if row
                        else c.execute(
                            "INSERT INTO semesters(user_id,title) VALUES(?,?)",
                            (uid, semester),
                        ).lastrowid
                    )
                    course = str(d.get("course", "")).strip()
                    if course:
                        validate(
                            c,
                            uid,
                            "courses",
                            {
                                "title": course,
                                "teacher": str(d.get("teacher", ""))[:200],
                                "semester_id": sem,
                            },
                        )
                        c.execute(
                            "INSERT INTO courses(user_id,title,teacher,semester_id) VALUES(?,?,?,?)",
                            (uid, course, str(d.get("teacher", ""))[:200], sem),
                        )
                    return self.reply(200, state(c, uid))
                if path == "/api/profile":
                    name = str(d.get("name", "")).strip()[:80]
                    if not name:
                        raise ValueError("Name is required")
                    prefs = d.get("preferences", {})
                    if not isinstance(prefs, dict) or len(json.dumps(prefs)) > 4000:
                        raise ValueError("Invalid preferences")
                    if prefs.get("timezone"):
                        try:
                            ZoneInfo(prefs["timezone"])
                        except (ValueError, TypeError, ZoneInfoNotFoundError):
                            raise ValueError(
                                "Enter a valid IANA timezone, such as Europe/London"
                            )
                    c.execute(
                        "UPDATE profiles SET name=?,university=?,semester=?,preferences=? WHERE user_id=?",
                        (
                            name,
                            str(d.get("university", ""))[:200],
                            str(d.get("semester", ""))[:100],
                            json.dumps(prefs),
                            uid,
                        ),
                    )
                    return self.reply(200, state(c, uid))
                if path == "/api/bulk":
                    ids = d.get("ids")
                    action = d.get("action")
                    if (
                        not isinstance(ids, list)
                        or not 1 <= len(ids) <= 200
                        or any(type(i) != int for i in ids)
                        or action not in ("archive", "done")
                    ):
                        raise ValueError("Invalid bulk action")
                    ids = list(set(ids))
                    rows = [
                        c.execute(
                            "SELECT * FROM tasks WHERE id=? AND user_id=?", (i, uid)
                        ).fetchone()
                        for i in ids
                    ]
                    if any(r is None for r in rows):
                        raise ValueError("Invalid task selection")
                    if action == "archive":
                        for i in ids:
                            c.execute(
                                "UPDATE tasks SET archived=1 WHERE id=? AND user_id=?",
                                (i, uid),
                            )
                    else:
                        for r in rows:
                            dep = r["dependency_id"]
                            if dep and dep not in ids:
                                status = c.execute(
                                    "SELECT status FROM tasks WHERE id=? AND user_id=?",
                                    (dep, uid),
                                ).fetchone()
                                if status and status[0] != "Done":
                                    raise ValueError("Complete dependencies first")
                        for i in ids:
                            c.execute(
                                "UPDATE tasks SET status='Done',completed=? WHERE id=? AND user_id=?",
                                (stamp(c, uid), i, uid),
                            )
                            spawn_recurrence(c, uid, i)
                    return self.reply(200, {"ok": True})
                if path == "/api/password":
                    old = str(d.get("current", ""))
                    new = str(d.get("password", ""))
                    row = c.execute(
                        "SELECT password,demo FROM users WHERE id=?", (uid,)
                    ).fetchone()
                    if (
                        row["demo"]
                        or len(old) > 128
                        or not verify(old, row["password"])
                    ):
                        raise ValueError("Current password is incorrect")
                    if not 10 <= len(new) <= 128:
                        raise ValueError("Password must be 10–128 characters")
                    c.execute(
                        "UPDATE users SET password=? WHERE id=?", (pw_hash(new), uid)
                    )
                    raw = SimpleCookie(self.headers.get("Cookie", ""))[
                        "sf_session"
                    ].value
                    c.execute(
                        "DELETE FROM sessions WHERE user_id=? AND token!=?",
                        (uid, digest(raw)),
                    )
                    return self.reply(
                        200, {"message": "Password changed. Other sessions signed out."}
                    )
                if path == "/api/workflow/preview":
                    prefs = json.loads(c.execute(
                        "SELECT preferences FROM profiles WHERE user_id=?", (uid,)
                    ).fetchone()[0])
                    provider = None
                    if d.get("use_ai") is True and os.getenv("AI_API_KEY"):
                        with lock:
                            hits = attempts.setdefault(("workflow-ai", uid), [])
                            hits[:] = [t for t in hits if t > time.time() - 60]
                            if len(hits) >= 5:
                                return self.reply(429, {"error": "AI plan limit reached. Try again in a minute."})
                            hits.append(time.time())
                        provider = get_provider()
                    result = workflow_ai.preview(c, uid, d, datetime.fromisoformat(stamp(c, uid)), prefs, provider)
                    if d.get("use_ai") is True and not provider:
                        result["notice"] = "AI is not configured. A template plan was generated."
                    return self.reply(200, result)
                if path == "/api/workflow/apply":
                    key = workflow_ai.request_key(d.get("request_key"))
                    c.execute("BEGIN IMMEDIATE")
                    if c.execute("SELECT 1 FROM workflow_saves WHERE user_id=? AND request_key=?",
                                 (uid, key)).fetchone():
                        return self.reply(200, state(c, uid))
                    now = datetime.fromisoformat(stamp(c, uid))
                    prefs = json.loads(c.execute(
                        "SELECT preferences FROM profiles WHERE user_id=?", (uid,)
                    ).fetchone()[0])
                    req = workflow_ai.validate_request(c, uid, d.get("request"), now)
                    tasks = workflow_ai.clean_tasks(d.get("tasks"))
                    slots = workflow_ai.validate_slots(d.get("slots"), tasks, req, now, prefs)
                    ids = []
                    for task in tasks:
                        item = {**task, "kind": "Task", "due": req["deadline"],
                                "course_id": req["course_id"]}
                        validate(c, uid, "tasks", item)
                        ids.append(c.execute(
                            "INSERT INTO tasks(user_id,title,duration,priority,kind,due,course_id) VALUES(?,?,?,?,?,?,?)",
                            (uid, item["title"], item["duration"], item["priority"], item["kind"],
                             item["due"], item["course_id"])
                        ).lastrowid)
                    event_ids = []
                    for slot in slots:
                        i = slot["task_index"]
                        event = {"title": tasks[i]["title"], "task_id": ids[i],
                                 "course_id": req["course_id"], "kind": "Study",
                                 "start": slot["start"], "end": slot["end"]}
                        validate(c, uid, "events", event)
                        event_ids.append(c.execute("INSERT INTO events(user_id,title,task_id,course_id,kind,start,end) VALUES(?,?,?,?,?,?,?)",
                                  (uid, event["title"], event["task_id"], event["course_id"],
                                   event["kind"], event["start"], event["end"])).lastrowid)
                    workflow_runs.create(c, uid, req, d.get("source"), ids, event_ids)
                    c.execute("INSERT INTO workflow_saves(user_id,request_key) VALUES(?,?)", (uid, key))
                    return self.reply(200, state(c, uid))
                if path == "/api/workflow/archive":
                    c.execute("BEGIN IMMEDIATE")
                    workflow_runs.archive(c, uid, d.get("run_id"), d.get("archived"))
                    return self.reply(200, {"ok": True})
                if path in ("/api/workflow/replan/preview", "/api/workflow/replan/apply"):
                    applying = path.endswith("/apply")
                    if applying:
                        key = workflow_ai.request_key(d.get("request_key"))
                        c.execute("BEGIN IMMEDIATE")
                        if c.execute("SELECT 1 FROM workflow_saves WHERE user_id=? AND request_key=?", (uid, key)).fetchone():
                            return self.reply(200, state(c, uid))
                    now = datetime.fromisoformat(stamp(c, uid))
                    prefs = json.loads(c.execute("SELECT preferences FROM profiles WHERE user_id=?", (uid,)).fetchone()[0])
                    if not applying:
                        return self.reply(200, workflow_runs.replan_preview(c, uid, d.get("run_id"), d.get("deadline"), now, prefs))
                    req, tasks, slots, info = workflow_runs.validate_replan(c, uid, d.get("run_id"), d.get("deadline"), d.get("slots"), now, prefs)
                    event_ids = []
                    for slot in slots:
                        task = tasks[slot["task_index"]]
                        event = {"title": task["title"], "task_id": task["task_id"], "course_id": req["course_id"],
                                 "kind": "Study", "start": slot["start"], "end": slot["end"]}
                        validate(c, uid, "events", event)
                        event_ids.append(c.execute("INSERT INTO events(user_id,title,task_id,course_id,kind,start,end) VALUES(?,?,?,?,?,?,?)",
                            (uid, event["title"], event["task_id"], event["course_id"], event["kind"], event["start"], event["end"])).lastrowid)
                    workflow_runs.finish_replan(c, uid, d["run_id"], req, info, event_ids)
                    c.execute("INSERT INTO workflow_saves(user_id,request_key) VALUES(?,?)", (uid, key))
                    return self.reply(200, state(c, uid))
                if path == "/api/schedule":
                    slots = d.get("slots")
                    if not isinstance(slots, list) or not 1 <= len(slots) <= 100:
                        raise ValueError("Select between 1 and 100 blocks")
                    for slot in slots:
                        validate(c, uid, "events", slot)
                        cols = ["user_id", *slot]
                        c.execute(
                            "INSERT INTO events ("
                            + ",".join(cols)
                            + ") VALUES("
                            + ",".join("?" for _ in cols)
                            + ")",
                            (uid, *slot.values()),
                        )
                    return self.reply(200, state(c, uid))
                if path == "/api/ai":
                    with lock:
                        hits = attempts.setdefault(("ai", uid), [])
                        hits[:] = [t for t in hits if t > time.time() - 60]
                        if len(hits) >= 10:
                            return self.reply(
                                429,
                                {
                                    "error": "Assistant request limit reached. Try again in a minute."
                                },
                            )
                        hits.append(time.time())
                    prompt = str(d.get("prompt", "")).strip()
                    if not prompt or len(prompt) > 3000:
                        raise ValueError("Enter a prompt under 3000 characters")
                    engine = d.get("engine", "local")
                    if engine == "hosted":
                        return self.reply(200, ai_call(c, uid, prompt))
                    if engine != "local":
                        raise ValueError("Unknown assistant engine.")
                    out = local_assistant.respond(c, uid, prompt, datetime.fromisoformat(stamp(c, uid)))
                    c.execute("INSERT INTO ai_interactions(user_id,prompt,response) VALUES(?,?,?)",
                              (uid, prompt, json.dumps(out)))
                    return self.reply(200, out)
                parts = path.strip("/").split("/")
                if len(parts) in (2, 3) and parts[0] == "api" and parts[1] in FIELDS:
                    table = parts[1]
                    ident = int(parts[2]) if len(parts) == 3 else None
                    if ident is not None and ident <= 0:
                        raise ValueError("Invalid record ID")
                    if ident:
                        old = c.execute(
                            f"SELECT * FROM {table} WHERE id=? AND user_id=?",
                            (ident, uid),
                        ).fetchone()
                        if not old:
                            return self.reply(404, {"error": "Record not found"})
                    if d.get("_delete"):
                        if not ident:
                            raise ValueError("Missing id")
                        c.execute(
                            f"DELETE FROM {table} WHERE id=? AND user_id=?",
                            (ident, uid),
                        )
                    else:
                        validate(c, uid, table, d, ident)
                        if table == "notes" and ident and "body" in d:
                            c.execute(
                                "INSERT INTO note_history(user_id,note_id,body) VALUES(?,?,?)",
                                (uid, ident, old["body"]),
                            )
                        if table == "tasks" and d.get("status") == "Done":
                            dependency = d.get(
                                "dependency_id", old["dependency_id"] if ident else None
                            )
                            if dependency:
                                dep = c.execute(
                                    "SELECT status FROM tasks WHERE id=? AND user_id=?",
                                    (dependency, uid),
                                ).fetchone()
                                if dep and dep[0] != "Done":
                                    raise ValueError("Complete the dependency first")
                            d["completed"] = stamp(c, uid)
                        elif table == "tasks" and "status" in d:
                            d["completed"] = ""
                        if ident:
                            if d:
                                c.execute(
                                    f"UPDATE {table} SET "
                                    + ",".join(k + "=?" for k in d)
                                    + " WHERE id=? AND user_id=?",
                                    (*d.values(), ident, uid),
                                )
                        else:
                            cols = ["user_id", *d.keys()]
                            c.execute(
                                f"INSERT INTO {table} ("
                                + ",".join(cols)
                                + ") VALUES("
                                + ",".join("?" for _ in cols)
                                + ")",
                                (uid, *d.values()),
                            )
                    if (
                        table == "tasks"
                        and d.get("status") == "Done"
                        and not d.get("_delete")
                    ):
                        task_id = (
                            ident
                            or c.execute("SELECT last_insert_rowid()").fetchone()[0]
                        )
                        spawn_recurrence(c, uid, task_id)
                    return self.reply(200, state(c, uid))
                return self.reply(404, {"error": "Not found"})
        except (ValueError, TypeError, KeyError, sqlite3.IntegrityError) as e:
            return self.reply(
                400,
                {
                    "error": "Record already exists or is invalid."
                    if isinstance(e, sqlite3.IntegrityError)
                    else str(e) or "Invalid request"
                },
            )
        except RuntimeError as e:
            return self.reply(502, {"error": str(e)})
        except Exception as e:
            print("Request error:", repr(e), flush=True)
            return self.reply(500, {"error": "Server error. Please try again."})

    def log_message(self, format, *args):
        pass


if __name__ == "__main__":
    migrate()
    host = os.getenv("HOST", "127.0.0.1")
    port = int(os.getenv("PORT", "8000"))
    print(f"StudyFlow listening on http://{host}:{port}", flush=True)
    ThreadingHTTPServer((host, port), Handler).serve_forever()
