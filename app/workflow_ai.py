"""Reviewable study plans. All dates are local wall times in the profile timezone."""
from datetime import datetime, timedelta
import re
import uuid

KINDS = ("Exam", "Assignment", "General")
PRIORITIES = ("Low", "Medium", "High")


def wall_time(value):
    if not isinstance(value, str) or not re.fullmatch(r"\d{4}-\d\d-\d\dT\d\d:\d\d", value):
        raise ValueError("Use a local date and time in YYYY-MM-DDTHH:MM format.")
    try:
        return datetime.fromisoformat(value)
    except ValueError:
        raise ValueError("Invalid date or time.") from None


def integer(value, low, high, label):
    if type(value) is not int or not low <= value <= high:
        raise ValueError(f"{label} must be between {low} and {high}.")
    return value


def validate_request(c, uid, data, now):
    if not isinstance(data, dict):
        raise ValueError("Invalid plan request.")
    goal = data.get("goal", "")
    if not isinstance(goal, str) or not 1 <= len(goal.strip()) <= 300:
        raise ValueError("Enter a goal of 1–300 characters.")
    kind = data.get("kind")
    if kind not in KINDS:
        raise ValueError("Choose an exam, assignment or general plan.")
    deadline = wall_time(data.get("deadline"))
    if not now < deadline <= now + timedelta(days=30):
        raise ValueError("Choose a deadline within the next 30 days.")
    daily = integer(data.get("daily_minutes"), 30, 240, "Daily study minutes")
    course = data.get("course_id")
    if course is not None:
        if type(course) is not int or not c.execute(
            "SELECT 1 FROM courses WHERE id=? AND user_id=?", (course, uid)
        ).fetchone():
            raise ValueError("Choose one of your courses.")
    return {"goal": goal.strip(), "kind": kind, "deadline": data["deadline"],
            "daily_minutes": daily, "course_id": course}


def availability(prefs):
    def parse(key, default):
        value = prefs.get(key, default)
        if not isinstance(value, str) or not re.fullmatch(r"\d\d:\d\d", value):
            raise ValueError("Set valid study hours in Settings.")
        try:
            return datetime.strptime(value, "%H:%M").time()
        except ValueError:
            raise ValueError("Set valid study hours in Settings.") from None
    start, end = parse("from", "09:00"), parse("until", "21:00")
    if end <= start:
        raise ValueError("Study hours must end after they start. Update Settings.")
    return start, end


def template_tasks(req, now):
    labels = {
        "Exam": ("Review syllabus and topics", "Revise key concepts", "Practice questions",
                 "Review mistakes", "Final recall practice"),
        "Assignment": ("Review assignment requirements", "Research and outline", "Draft the work",
                       "Review and revise", "Check and submit"),
        "General": ("Define the study objectives", "Review core material", "Practice the material",
                    "Review mistakes", "Recap and reflect"),
    }[req["kind"]]
    days = max(1, (wall_time(req["deadline"]).date() - now.date()).days + 1)
    total = req["daily_minutes"] * min(days, 5)
    base, extra = divmod(total, len(labels))
    goal = req["goal"][:140]
    return [{"title": f"{label} · {goal}", "duration": base + (i < extra),
             "priority": "High" if i == 0 else "Medium"} for i, label in enumerate(labels)]


def clean_tasks(tasks):
    if not isinstance(tasks, list) or not 1 <= len(tasks) <= 8:
        raise ValueError("A plan must contain 1–8 tasks.")
    result = []
    for task in tasks:
        if not isinstance(task, dict):
            raise ValueError("Invalid task.")
        title = task.get("title")
        if not isinstance(title, str) or not 1 <= len(title.strip()) <= 200:
            raise ValueError("Task titles must contain 1–200 characters.")
        duration = integer(task.get("duration"), 5, 240, "Task duration")
        priority = task.get("priority")
        if priority not in PRIORITIES:
            raise ValueError("Invalid task priority.")
        result.append({"title": title.strip(), "duration": duration, "priority": priority})
    return result


def busy_intervals(c, uid, start, end):
    intervals = []
    for row in c.execute("SELECT start,end,recurrence FROM events WHERE user_id=?", (uid,)):
        try:
            a, b = (datetime.fromisoformat(row[k]).replace(tzinfo=None) for k in ("start", "end"))
        except (TypeError, ValueError):
            continue
        if b <= a:
            continue
        rec = row["recurrence"]
        if rec in ("Daily", "Weekly"):
            step = timedelta(days=1 if rec == "Daily" else 7)
            offset = max(0, (start - b) // step)
            a, b = a + offset * step, b + offset * step
            while a < end:
                if b > start:
                    intervals.append((a, b))
                a, b = a + step, b + step
        elif a < end and b > start:
            intervals.append((a, b))
    return sorted(intervals)


def schedule(c, uid, req, tasks, now, prefs, daily_used=None):
    deadline = wall_time(req["deadline"])
    opening, closing = availability(prefs)
    busy = busy_intervals(c, uid, now, deadline)
    slots, remaining = [], []
    cursor = now.replace(second=0, microsecond=0)
    # Round up to the next five-minute boundary.
    cursor += timedelta(minutes=(-cursor.minute) % 5)
    day = now.date()
    while day <= deadline.date():
        left = max(0, req["daily_minutes"] - (daily_used or {}).get(day, 0))
        start = max(cursor, datetime.combine(day, opening))
        end = min(deadline, datetime.combine(day, closing))
        for index, task in enumerate(tasks):
            used = sum(s["minutes"] for s in slots if s["task_index"] == index)
            needed = task["duration"] - used
            while needed > 0 and left >= 5 and start < end and len(slots) < 100:
                collision = next(((a, b) for a, b in busy if start < b and start >= a), None)
                if collision:
                    start = collision[1]
                    continue
                next_busy = min((a for a, b in busy if a > start), default=end)
                available = int((min(end, next_busy) - start).total_seconds() // 60)
                length = min(45, needed, left, available)
                if length < 5:
                    if next_busy < end:
                        start = next((b for a, b in busy if a == next_busy), next_busy)
                        continue
                    break
                finish = start + timedelta(minutes=length)
                slots.append({"task_index": index, "start": start.isoformat(timespec="minutes"),
                              "end": finish.isoformat(timespec="minutes"), "minutes": length})
                needed -= length
                left -= length
                start = finish + timedelta(minutes=10)
            if left < 5 or len(slots) >= 100:
                break
        day += timedelta(days=1)
        cursor = datetime.combine(day, opening)
    for i, task in enumerate(tasks):
        remaining.append(task["duration"] - sum(s["minutes"] for s in slots if s["task_index"] == i))
    return slots, remaining


def preview(c, uid, data, now, prefs, provider=None):
    req = validate_request(c, uid, data, now)
    availability(prefs)
    source, notice = "template", ""
    tasks = template_tasks(req, now)
    if data.get("use_ai") is True and provider:
        try:
            result = provider.generate(
                "Create 3 to 8 sequential study tasks for the supplied goal. "
                "Each duration must be 5 to 240 minutes. Return an answer and tasks "
                "with title, duration and priority. Keep the total realistic for the available time.",
                {k: req[k] for k in ("goal", "kind", "deadline", "daily_minutes")},
            )
            tasks = clean_tasks(result["tasks"])
            source = "ai"
        except (ValueError, RuntimeError, KeyError, TypeError):
            notice = "AI was unavailable or returned an invalid plan. A template plan was generated."
    tasks = clean_tasks(tasks)
    slots, remaining = schedule(c, uid, req, tasks, now, prefs)
    return {"request": req, "tasks": tasks, "slots": slots, "remaining": remaining,
            "source": source, "notice": notice}


def request_key(value):
    try:
        parsed = uuid.UUID(value)
        if str(parsed) != value:
            raise ValueError()
    except (ValueError, TypeError, AttributeError):
        raise ValueError("Invalid save request key.") from None
    return value


def validate_slots(data, tasks, req, now, prefs):
    if not isinstance(data, list) or len(data) > 100:
        raise ValueError("Invalid study blocks.")
    opening, closing = availability(prefs)
    deadline = wall_time(req["deadline"])
    totals, daily, intervals, result = [0] * len(tasks), {}, [], []
    for slot in data:
        if not isinstance(slot, dict):
            raise ValueError("Invalid study block.")
        i = integer(slot.get("task_index"), 0, len(tasks) - 1, "Task index")
        start, end = wall_time(slot.get("start")), wall_time(slot.get("end"))
        minutes = int((end - start).total_seconds() / 60)
        if start < now or end > deadline or not 5 <= minutes <= 45:
            raise ValueError("Blocks must be in the future, before the deadline and 5–45 minutes long.")
        if start.date() != end.date() or start.time() < opening or end.time() > closing:
            raise ValueError("Blocks must fit your study hours.")
        if any(start < b and end > a for a, b in intervals):
            raise ValueError("Study blocks overlap.")
        intervals.append((start, end))
        totals[i] += minutes
        daily[start.date()] = daily.get(start.date(), 0) + minutes
        if totals[i] > tasks[i]["duration"] or daily[start.date()] > req["daily_minutes"]:
            raise ValueError("Study blocks exceed a task duration or daily limit.")
        result.append({"task_index": i, "start": slot["start"], "end": slot["end"]})
    return result
