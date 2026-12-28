import http.cookiejar
import io
import json
import os
import sys
import tempfile
import threading
import unittest
import urllib.error
import urllib.request
from http.server import ThreadingHTTPServer
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import ai_service
import server


class Client:
    def __init__(self, url):
        self.url = url
        self.opener = urllib.request.build_opener(
            urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar())
        )

    def call(self, path, data=None, origin=None):
        headers = {"Content-Type": "application/json"}
        if origin:
            headers["Origin"] = origin
        req = urllib.request.Request(
            self.url + "/api/" + path,
            data=None if data is None else json.dumps(data).encode(),
            headers=headers,
        )
        try:
            with self.opener.open(req, timeout=10) as r:
                return r.status, json.load(r)
        except urllib.error.HTTPError as e:
            with e:
                return e.code, json.load(e)

    def register(self, email="student@example.edu"):
        return self.call(
            "register",
            {"name": "Student", "email": email, "password": "correct horse battery"},
        )


class ApiTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory()
        server.DB = Path(cls.tmp.name) / "test.sqlite3"
        server.migrate()
        cls.http = ThreadingHTTPServer(("127.0.0.1", 0), server.Handler)
        cls.thread = threading.Thread(target=cls.http.serve_forever, daemon=True)
        cls.thread.start()
        cls.url = "http://127.0.0.1:" + str(cls.http.server_port)

    @classmethod
    def tearDownClass(cls):
        cls.http.shutdown()
        cls.http.server_close()
        cls.tmp.cleanup()

    def setUp(self):
        with server.conn() as c:
            c.execute("DELETE FROM users")
        server.attempts.clear()
        self.client = Client(self.url)

    def test_authentication_and_security(self):
        self.assertEqual(self.client.call("state")[0], 401)
        self.assertEqual(self.client.register()[0], 200)
        self.assertEqual(
            self.client.call("tasks", {"title": "X"}, origin="https://evil.example")[0],
            403,
        )
        self.assertEqual(self.client.call("logout", {})[0], 200)
        self.assertEqual(self.client.call("state")[0], 401)
        self.assertEqual(
            self.client.call(
                "login", {"email": "student@example.edu", "password": "wrong password"}
            )[0],
            401,
        )
        self.assertEqual(
            self.client.call(
                "login",
                {"email": "student@example.edu", "password": "correct horse battery"},
            )[0],
            200,
        )
        self.assertEqual(
            self.client.call(
                "password",
                {
                    "current": "correct horse battery",
                    "password": "another strong password",
                },
            )[0],
            200,
        )

    def test_tasks_ownership_dependencies_recurrence(self):
        self.client.register()
        _, s = self.client.call(
            "tasks",
            {"title": "Read chapter", "due": "2027-01-03T10:00", "recurrence": "Daily"},
        )
        first = s["tasks"][0]["id"]
        _, s = self.client.call(
            "tasks", {"title": "Write summary", "dependency_id": first}
        )
        second = s["tasks"][0]["id"]
        self.assertEqual(
            self.client.call("tasks/" + str(second), {"status": "Done"})[0], 400
        )
        _, s = self.client.call("tasks/" + str(first), {"status": "Done"})
        self.assertEqual(len(s["tasks"]), 3)
        self.assertEqual(s["tasks"][0]["due"], "2027-01-04T10:00")
        self.assertEqual(
            self.client.call("tasks/" + str(first), {"dependency_id": second})[0], 400
        )
        self.assertEqual(
            self.client.call("tasks/" + str(second), {"status": "Done"})[0], 200
        )
        other = Client(self.url)
        other.register("other@example.edu")
        self.assertEqual(
            other.call("tasks/" + str(first), {"title": "Intrusion"})[0], 404
        )
        self.assertEqual(
            other.call("tasks", {"title": "Bad link", "dependency_id": first})[0], 400
        )
        self.assertEqual(
            self.client.call("tasks/" + str(second), {"_delete": True})[0], 200
        )

    def test_academics_notes_habits_export(self):
        self.client.register()
        _, s = self.client.call(
            "semesters", {"title": "Spring", "start": "2027-01-01", "end": "2027-05-01"}
        )
        sem = s["semesters"][0]["id"]
        _, s = self.client.call(
            "courses", {"title": "Databases", "semester_id": sem, "credits": 3}
        )
        course = s["courses"][0]["id"]
        _, s = self.client.call(
            "tasks",
            {
                "title": "Exam",
                "kind": "Exam",
                "course_id": course,
                "due": "2027-02-01T10:00",
            },
        )
        task = s["tasks"][0]["id"]
        _, s = self.client.call(
            "notes",
            {"title": "Notes", "body": "First", "course_id": course, "task_id": task},
        )
        note = s["notes"][0]["id"]
        _, s = self.client.call("notes/" + str(note), {"body": "Second"})
        self.assertEqual(s["note_history"][0]["body"], "First")
        _, s = self.client.call("habits", {"title": "Read", "target": 2})
        habit = s["habits"][0]["id"]
        self.assertEqual(
            self.client.call(
                "habit_logs", {"habit_id": habit, "day": "2027-01-02", "count": 2}
            )[0],
            200,
        )
        self.assertEqual(
            self.client.call(
                "focus_sessions",
                {"minutes": 25, "started": "2027-01-02T10:00", "task_id": task},
            )[0],
            200,
        )
        _, export = self.client.call("export")
        self.assertEqual(export["focus_sessions"][0]["minutes"], 25)
        self.assertEqual(export["habit_logs"][0]["count"], 2)
        self.assertNotIn("password", export["profile"])

    def test_calendar_conflicts_and_atomic_schedule(self):
        self.client.register()
        event = {
            "title": "Class",
            "kind": "Class",
            "start": "2027-01-04T09:00",
            "end": "2027-01-04T10:00",
            "recurrence": "Weekly",
        }
        self.assertEqual(self.client.call("events", event)[0], 200)
        clash = {
            "title": "Study",
            "start": "2027-01-11T09:30",
            "end": "2027-01-11T10:30",
        }
        self.assertEqual(self.client.call("events", clash)[0], 400)
        good = {
            "title": "Study",
            "start": "2027-01-04T11:00",
            "end": "2027-01-04T12:00",
        }
        self.assertEqual(self.client.call("schedule", {"slots": [good, clash]})[0], 400)
        _, s = self.client.call("state")
        self.assertEqual(len(s["events"]), 1)
        ident = s["events"][0]["id"]
        self.assertEqual(
            self.client.call(
                "events/" + str(ident),
                {"start": "2027-01-04T10:00", "end": "2027-01-04T11:00"},
            )[0],
            200,
        )

    def test_bulk_and_validation(self):
        self.client.register()
        _, s = self.client.call("tasks", {"title": "One"})
        ident = s["tasks"][0]["id"]
        self.assertEqual(
            self.client.call("bulk", {"ids": [ident], "action": "done"})[0], 200
        )
        _, s = self.client.call("state")
        self.assertEqual(s["tasks"][0]["status"], "Done")
        self.assertEqual(
            self.client.call("tasks", {"title": "Bad", "duration": -1})[0], 400
        )
        self.assertEqual(
            self.client.call(
                "profile", {"name": "S", "preferences": {"timezone": "Invalid/Zone"}}
            )[0],
            400,
        )

    def test_ai_missing_and_provider_validation(self):
        self.client.register()
        with patch.dict(os.environ, {}, clear=True):
            self.assertEqual(self.client.call("ai", {"prompt": "Plan my week"})[0], 400)
        with server.conn() as c:
            uid = c.execute("SELECT id FROM users").fetchone()[0]
            response = {
                "choices": [
                    {
                        "message": {
                            "content": json.dumps(
                                {
                                    "answer": "Review the lab.",
                                    "tasks": [
                                        {
                                            "title": "Review",
                                            "duration": 20,
                                            "priority": "High",
                                        }
                                    ],
                                }
                            )
                        }
                    }
                ]
            }
            with (
                patch.dict(os.environ, {"AI_API_KEY": "test"}),
                patch.object(
                    ai_service.urllib.request,
                    "urlopen",
                    return_value=io.BytesIO(json.dumps(response).encode()),
                ),
            ):
                self.assertEqual(
                    server.ai_call(c, uid, "Plan")["tasks"][0]["duration"], 20
                )
            bad = {
                "choices": [
                    {
                        "message": {
                            "content": '{"answer":"x","tasks":[{"title":"x","duration":-1,"priority":"High"}]}'
                        }
                    }
                ]
            }
            with (
                patch.dict(os.environ, {"AI_API_KEY": "test"}),
                patch.object(
                    ai_service.urllib.request,
                    "urlopen",
                    return_value=io.BytesIO(json.dumps(bad).encode()),
                ),
            ):
                with self.assertRaises(RuntimeError):
                    server.ai_call(c, uid, "Plan")
            with (
                patch.dict(os.environ, {"AI_API_KEY": "test"}),
                patch.object(
                    ai_service.urllib.request,
                    "urlopen",
                    side_effect=urllib.error.HTTPError("url", 429, "limit", {}, None),
                ),
            ):
                with self.assertRaisesRegex(RuntimeError, "rate limit"):
                    server.ai_call(c, uid, "Plan")

    def test_onboarding_focus_and_password_reset(self):
        self.client.register()
        status, s = self.client.call(
            "onboard",
            {
                "name": "Student",
                "university": "University",
                "semester": "Spring",
                "preferences": {"from": "09:00", "until": "17:00", "focusGoal": 45},
                "course": "Databases",
                "teacher": "Lee",
            },
        )
        self.assertEqual(status, 200)
        self.assertEqual(s["courses"][0]["title"], "Databases")
        _, s = self.client.call(
            "tasks", {"title": "Review", "course_id": s["courses"][0]["id"]}
        )
        task = s["tasks"][0]["id"]
        _, s = self.client.call(
            "focus_sessions",
            {"task_id": task, "minutes": 25, "started": "2027-01-02T10:00"},
        )
        self.assertEqual(s["tasks"][0]["actual"], 25)
        self.client.call("tasks/" + str(task), {"status": "Done"})
        _, s = self.client.call("state")
        self.assertTrue(any(a["status"] == "Done" for a in s["task_activity"]))
        with (
            patch.dict(
                os.environ,
                {"SMTP_HOST": "smtp.example.edu", "MAIL_FROM": "help@example.edu"},
            ),
            patch.object(server.smtplib, "SMTP") as smtp,
        ):
            self.assertEqual(
                self.client.call("recover", {"email": "student@example.edu"})[0], 200
            )
            msg = smtp.return_value.__enter__.return_value.send_message.call_args.args[
                0
            ]
            token = msg.get_content().split("reset=")[1].strip()
        self.assertEqual(
            self.client.call(
                "reset", {"token": token, "password": "new secure password"}
            )[0],
            200,
        )
        self.assertEqual(self.client.call("state")[0], 401)
        self.assertEqual(
            self.client.call(
                "login",
                {"email": "student@example.edu", "password": "new secure password"},
            )[0],
            200,
        )

    def test_recovery_configuration_and_demo(self):
        with patch.dict(os.environ, {}, clear=True):
            self.assertEqual(
                self.client.call("recover", {"email": "student@example.edu"})[0], 400
            )
        status, s = self.client.call("demo", {})
        self.assertEqual(status, 200)
        self.assertEqual(s["profile"]["demo"], 1)
        self.assertTrue(s["tasks"])
        self.assertTrue(s["focus_sessions"])


if __name__ == "__main__":
    unittest.main(verbosity=2)
