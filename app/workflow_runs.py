"""Reusable planning templates, saved workflow history and reviewed recovery plans."""
from datetime import datetime, timedelta
import math
import workflow_ai

TEMPLATES = (
    {"key": "exam", "name": "Exam revision", "kind": "Exam", "days": 7,
     "daily_minutes": 60, "goal": "Prepare for my exam", "description": "Review, practice and recap before an exam."},
    {"key": "assignment", "name": "Assignment preparation", "kind": "Assignment", "days": 5,
     "daily_minutes": 60, "goal": "Complete my assignment", "description": "Outline, draft and review an assignment."},
    {"key": "daily", "name": "Daily study plan", "kind": "General", "days": 1,
     "daily_minutes": 45, "goal": "Plan my next study session", "description": "Organize a short study session."},
    {"key": "weekly", "name": "Weekly goal review", "kind": "General", "days": 7,
     "daily_minutes": 45, "goal": "Review my weekly study goals", "description": "Plan a week of review and practice."},
)


def owned(c, uid, run_id):
    if type(run_id) is not int or run_id < 1:
        raise ValueError("Invalid workflow ID.")
    row = c.execute("SELECT * FROM workflow_runs WHERE id=? AND user_id=?", (run_id, uid)).fetchone()
    if not row:
        raise ValueError("Workflow not found.")
    return dict(row)


def audit(c, run_id, action, deadline, count=0):
    c.execute("INSERT INTO workflow_run_updates(run_id,action,deadline,blocks_added) VALUES(?,?,?,?)",
              (run_id, action, deadline, count))


def create(c, uid, req, source, task_ids, event_ids):
    source = source if source in ("ai", "template") else "template"
    run_id = c.execute(
        "INSERT INTO workflow_runs(user_id,goal,kind,deadline,daily_minutes,course_id,source) VALUES(?,?,?,?,?,?,?)",
        (uid, req["goal"], req["kind"], req["deadline"], req["daily_minutes"], req["course_id"], source)
    ).lastrowid
    c.executemany("INSERT INTO workflow_run_tasks(run_id,ordinal,task_id) VALUES(?,?,?)",
                  [(run_id, i, ident) for i, ident in enumerate(task_ids)])
    add_blocks(c, run_id, event_ids)
    audit(c, run_id, "created", req["deadline"], len(event_ids))
    return run_id


def add_blocks(c, run_id, ids):
    c.executemany("INSERT INTO workflow_run_blocks(run_id,event_id) VALUES(?,?)",
                  [(run_id, ident) for ident in ids])


def request_for(run):
    return {k: run[k] for k in ("goal", "kind", "deadline", "daily_minutes", "course_id")}


def detail(c, uid, run_id, now):
    run = owned(c, uid, run_id)
    tasks = [dict(r) for r in c.execute(
        "SELECT t.id,t.title,t.status,t.duration,t.actual FROM workflow_run_tasks rt "
        "JOIN tasks t ON t.id=rt.task_id AND t.user_id=? WHERE rt.run_id=? ORDER BY rt.ordinal",
        (uid, run_id))]
    by_id = {t["id"]: t for t in tasks}
    blocks = [dict(r) for r in c.execute(
        "SELECT e.id,e.task_id,e.start,e.end FROM workflow_run_blocks rb "
        "JOIN events e ON e.id=rb.event_id AND e.user_id=? WHERE rb.run_id=? ORDER BY e.start",
        (uid, run_id)) if r["task_id"] in by_id]
    upcoming = past = 0
    for b in blocks:
        try:
            end = datetime.fromisoformat(b["end"]).replace(tzinfo=None)
        except (TypeError, ValueError):
            continue
        if end > now:
            upcoming += 1
        elif by_id[b["task_id"]]["status"] != "Done":
            past += 1
    updates = [dict(r) for r in c.execute(
        "SELECT action,deadline,blocks_added,created FROM workflow_run_updates WHERE run_id=? ORDER BY id DESC LIMIT 30",
        (run_id,))]
    return {**run, "tasks": tasks, "blocks": blocks, "updates": updates,
            "progress": {"total": len(tasks), "done": sum(t["status"] == "Done" for t in tasks),
                         "upcoming_blocks": upcoming, "past_uncompleted_blocks": past}}


def dashboard(c, uid, now):
    ids = [r[0] for r in c.execute(
        "SELECT id FROM workflow_runs WHERE user_id=? ORDER BY archived,id DESC LIMIT 50", (uid,))]
    runs = []
    for ident in ids:
        d = detail(c, uid, ident, now)
        runs.append({k: d[k] for k in ("id", "goal", "kind", "deadline", "archived", "source", "created", "progress")})
    return {"templates": TEMPLATES, "runs": runs}


def archive(c, uid, run_id, archived):
    if type(archived) is not bool:
        raise ValueError("Invalid archive setting.")
    run = owned(c, uid, run_id)
    if bool(run["archived"]) != archived:
        c.execute("UPDATE workflow_runs SET archived=? WHERE id=? AND user_id=?", (int(archived), run_id, uid))
        audit(c, run_id, "archived" if archived else "restored", run["deadline"])


def recovery(c, uid, run_id, deadline, now):
    run = owned(c, uid, run_id)
    if run["archived"]:
        raise ValueError("Restore this workflow before replanning.")
    req = request_for(run)
    req["deadline"] = deadline
    req = workflow_ai.validate_request(c, uid, req, now)
    end = workflow_ai.wall_time(deadline)
    info = detail(c, uid, run_id, now)
    future = {}
    daily_used = {}
    for b in info["blocks"]:
        try:
            a, z = (datetime.fromisoformat(b[k]).replace(tzinfo=None) for k in ("start", "end"))
        except (TypeError, ValueError):
            continue
        if z <= now or z <= a:
            continue
        if z > end:
            raise ValueError("The deadline is before an existing future block. Choose a later deadline or edit the calendar first.")
        future[b["task_id"]] = future.get(b["task_id"], 0) + int((z - a).total_seconds() // 60)
        day = max(a.date(), now.date())
        while day <= z.date():
            lo = datetime.combine(day, datetime.min.time())
            hi = lo + timedelta(days=1)
            minutes = max(0, int((min(z, hi) - max(a, lo)).total_seconds() // 60))
            daily_used[day] = daily_used.get(day, 0) + minutes
            day += timedelta(days=1)
    tasks = []
    for t in info["tasks"]:
        if t["status"] == "Done":
            continue
        left = max(0, math.floor(t["duration"] - t["actual"] - future.get(t["id"], 0)))
        if left >= 5:
            tasks.append({"task_id": t["id"], "title": t["title"], "duration": left,
                          "priority": "Medium"})
    return req, tasks, daily_used, info


def replan_preview(c, uid, run_id, deadline, now, prefs):
    req, tasks, used, info = recovery(c, uid, run_id, deadline, now)
    slots, remaining = workflow_ai.schedule(c, uid, req, tasks, now, prefs, daily_used=used)
    return {"run_id": run_id, "request": req, "tasks": tasks, "slots": slots,
            "remaining": remaining, "past_uncompleted_blocks": info["progress"]["past_uncompleted_blocks"]}


def validate_replan(c, uid, run_id, deadline, slots, now, prefs):
    req, tasks, used, info = recovery(c, uid, run_id, deadline, now)
    if not isinstance(slots, list) or len(slots) > 100:
        raise ValueError("Invalid recovery blocks.")
    indexes = {t["task_id"]: i for i, t in enumerate(tasks)}
    normalized = []
    for s in slots:
        if not isinstance(s, dict) or type(s.get("task_id")) is not int or s["task_id"] not in indexes:
            raise ValueError("A recovery task changed. Generate a new proposal.")
        normalized.append({"task_index": indexes[s["task_id"]], "start": s.get("start"), "end": s.get("end")})
    valid = workflow_ai.validate_slots(normalized, tasks, req, now, prefs)
    daily = dict(used)
    for s in valid:
        a, b = workflow_ai.wall_time(s["start"]), workflow_ai.wall_time(s["end"])
        daily[a.date()] = daily.get(a.date(), 0) + int((b-a).total_seconds() // 60)
        if daily[a.date()] > req["daily_minutes"]:
            raise ValueError("Recovery blocks exceed the daily limit including existing blocks.")
    return req, tasks, valid, info


def finish_replan(c, uid, run_id, req, info, event_ids):
    c.execute("UPDATE workflow_runs SET deadline=? WHERE id=? AND user_id=?", (req["deadline"], run_id, uid))
    for task in info["tasks"]:
        if task["status"] != "Done":
            c.execute("UPDATE tasks SET due=? WHERE id=? AND user_id=?", (req["deadline"], task["id"], uid))
    add_blocks(c, run_id, event_ids)
    audit(c, run_id, "replanned", req["deadline"], len(event_ids))
