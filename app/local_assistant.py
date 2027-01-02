"""Local, trained intent routing with read-only, user-scoped workspace responses."""
from datetime import datetime, timedelta
from functools import lru_cache
import json
from train_assistant import MODEL, predict


@lru_cache(maxsize=1)
def load_model():
    model = json.loads(MODEL.read_text())
    if model.get("format") != 1 or not model.get("counts"):
        raise ValueError("Invalid local assistant model")
    return model


def calendar_items(c, uid, now):
    end = now + timedelta(days=7)
    items = []
    for row in c.execute("SELECT title,start,end,recurrence FROM events WHERE user_id=?", (uid,)):
        try:
            start, finish = (datetime.fromisoformat(row[k]).replace(tzinfo=None) for k in ("start", "end"))
        except (ValueError, TypeError):
            continue
        if finish <= start:
            continue
        step = {"Daily": timedelta(days=1), "Weekly": timedelta(days=7)}.get(row["recurrence"])
        if step and finish <= now:
            offset = (now - finish) // step + 1
            start, finish = start + offset * step, finish + offset * step
        while start < end:
            if finish > now:
                items.append((start, row["title"]))
            if not step:
                break
            start, finish = start + step, finish + step
    return sorted(items, key=lambda x: x[0])[:8]


def respond(c, uid, prompt, now):
    intent, confidence = predict(load_model(), prompt)
    day = now.date().isoformat()
    tasks = []
    if intent == "tasks":
        q = prompt.lower()
        deadline_query = any(word in q for word in ("due", "overdue", "deadline"))
        filter_sql, params = "", [uid]
        if "overdue" in q:
            filter_sql = " AND due!='' AND substr(due,1,10)<?"
            params.append(day)
        elif deadline_query:
            filter_sql = " AND due!='' AND substr(due,1,10)>=? AND substr(due,1,10)<=?"
            params.extend((day, (now + timedelta(days=7)).date().isoformat()))
        order = ("due," if deadline_query else "") + (
            "CASE priority WHEN 'High' THEN 0 WHEN 'Medium' THEN 1 ELSE 2 END, "
            "CASE WHEN due IS NULL OR due='' THEN 1 ELSE 0 END,due")
        rows = c.execute(
            "SELECT title,priority,due FROM tasks WHERE user_id=? AND status!='Done' AND archived=0"
            + filter_sql + " ORDER BY " + order + " LIMIT 8", params).fetchall()
        label = "Overdue tasks" if "overdue" in q else ("Tasks due in the next 7 days" if deadline_query else "Highest-priority open tasks")
        answer = label + ":\n" + "\n".join(
            f"• {r['title']} · {r['priority']}" + (f" · due {r['due']}" if r["due"] else "") for r in rows) if rows else "No matching open, unarchived tasks."
    elif intent == "calendar":
        rows = calendar_items(c, uid, now)
        answer = "Upcoming calendar items over the next 7 days:\n" + "\n".join(
            f"• {start.isoformat(timespec='minutes')} · {title}" for start, title in rows) if rows else "No calendar items found in the next 7 days."
    elif intent == "focus":
        weekly = "week" in prompt.lower()
        start = (now - timedelta(days=now.weekday())).date().isoformat() if weekly else day
        minutes, count = c.execute(
            "SELECT coalesce(sum(minutes),0),count(*) FROM focus_sessions WHERE user_id=? AND substr(started,1,10)>=? AND substr(started,1,10)<=?",
            (uid, start, day)).fetchone()
        period = "This week so far" if weekly else "Today"
        answer = f"{period} you logged {minutes:g} focus minutes across {count} sessions."
    elif intent == "habits":
        rows = c.execute(
            "SELECT h.title,h.target,coalesce(l.count,0) AS checked FROM habits h "
            "LEFT JOIN habit_logs l ON l.habit_id=h.id AND l.user_id=h.user_id AND l.day=? "
            "WHERE h.user_id=? ORDER BY h.title LIMIT 10", (day, uid)).fetchall()
        answer = "Today's habit check-ins:\n" + "\n".join(
            f"• {r['title']} · {r['checked']}/{r['target']}" for r in rows) if rows else "You have no habits yet. Add one in Habits."
    elif intent == "progress":
        if "daily study brief" in prompt.lower():
            rows = c.execute(
                "SELECT title,due FROM tasks WHERE user_id=? AND status!='Done' AND archived=0 "
                "ORDER BY CASE priority WHEN 'High' THEN 0 WHEN 'Medium' THEN 1 ELSE 2 END, "
                "CASE WHEN due IS NULL OR due='' THEN 1 ELSE 0 END,due LIMIT 3", (uid,)).fetchall()
            minutes = c.execute("SELECT coalesce(sum(minutes),0) FROM focus_sessions WHERE user_id=? AND substr(started,1,10)=?",
                                (uid, day)).fetchone()[0]
            priorities = "\n".join("• " + r["title"] + (f" · due {r['due']}" if r["due"] else "") for r in rows)
            answer = f"Today's focus time: {minutes:g} minutes.\n" + (
                "Top open tasks:\n" + priorities if rows else "No open tasks found.")
        elif "week" in prompt.lower():
            import phase3
            report = phase3.weekly(c, uid, now.isoformat())
            m = report["metrics"]
            answer = (f"Week of {report['week_start']}: {m['completed_tasks']} tasks completed, "
                      f"{m['focus_minutes']:g} focus minutes, and {m['habit_checkins']} habit check-ins.")
        else:
            total, done = c.execute(
                "SELECT count(*),coalesce(sum(status='Done'),0) FROM tasks WHERE user_id=? AND archived=0", (uid,)).fetchone()
            minutes = c.execute("SELECT coalesce(sum(minutes),0) FROM focus_sessions WHERE user_id=? AND substr(started,1,10)=?",
                                (uid, day)).fetchone()[0]
            answer = f"Workspace progress: {done} of {total} active tasks completed. Today you logged {minutes:g} focus minutes."
    elif intent == "courses":
        rows = c.execute(
            "SELECT c.title,count(t.id) AS open_tasks FROM courses c LEFT JOIN tasks t "
            "ON t.course_id=c.id AND t.user_id=c.user_id AND t.status!='Done' AND t.archived=0 "
            "WHERE c.user_id=? GROUP BY c.id ORDER BY open_tasks DESC,c.title LIMIT 10", (uid,)).fetchall()
        answer = "Courses and open tasks:\n" + "\n".join(
            f"• {r['title']} · {r['open_tasks']} open tasks" for r in rows) if rows else "You have no courses yet. Add one in Courses."
    elif intent == "plan":
        labels = ("Review exam topics", "Practice exam questions", "Review mistakes and recall") if "exam" in prompt.lower() else (
            ("Review assignment requirements", "Draft the assignment", "Review and submit") if any(w in prompt.lower() for w in ("assignment", "homework")) else
            ("Review core material", "Practice what you learned", "Recap and note questions"))
        tasks = [{"title": title, "duration": 25 if i < 2 else 15, "priority": "High" if i == 0 else "Medium"}
                 for i, title in enumerate(labels)]
        answer = "Here is a starter study plan. Review the suggested tasks before adding them. Use Workflow AI for a deadline-aware calendar plan."
    elif intent == "help":
        answer = ("I can summarize your tasks, calendar, focus time, habits, courses and progress, or suggest a starter study plan. "
                  "Use Tasks to manage work, Calendar for events, and Workflow AI to review a scheduled plan.")
    else:
        answer = ("I can help with StudyFlow tasks, calendar, focus time, habits, courses, progress and study plans. "
                  "Try asking ‘What tasks are due soon?’ or ‘Show my focus time today.’")
    return {"answer": answer, "tasks": tasks, "engine": "studyflow-local-v1",
            "intent": intent, "confidence": confidence}
