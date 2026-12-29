"""Phase 3 reporting, achievements and aggregate administration."""
from datetime import date, datetime, timedelta, timezone

BADGES = (
    ("first_focus", "First focus", "Log one focus session", 1),
    ("focus_five", "Finding rhythm", "Log five focus sessions", 5),
    ("focus_hour", "Focused hour", "Log 60 focus minutes", 60),
    ("tasks_five", "Task finisher", "Complete five tasks", 5),
    ("habit_five", "Habit builder", "Log five habit check-ins", 5),
    ("focus_streak", "Three-day streak", "Focus on three consecutive days", 3),
    ("goal_first", "Goal reached", "Reach a goal", 1),
)


def visit(c, uid):
    c.execute("INSERT OR IGNORE INTO daily_visits(user_id,day) VALUES(?,?)",
              (uid, datetime.now(timezone.utc).date().isoformat()))


def page_view(c):
    day = datetime.now(timezone.utc).date().isoformat()
    c.execute("INSERT INTO site_page_views(day,views) VALUES(?,1) "
              "ON CONFLICT(day) DO UPDATE SET views=views+1", (day,))


def achievements(c, uid):
    def scalar(sql):
        return c.execute(sql, (uid,)).fetchone()[0] or 0

    days = [r[0] for r in c.execute(
        "SELECT DISTINCT substr(started,1,10) FROM focus_sessions WHERE user_id=? ORDER BY 1", (uid,))]
    best = run = 0
    previous = None
    for day in days:
        try:
            current = date.fromisoformat(day)
        except (TypeError, ValueError):
            continue
        run = run + 1 if previous and current - previous == timedelta(days=1) else 1
        best = max(best, run)
        previous = current
    values = (
        scalar("SELECT count(*) FROM focus_sessions WHERE user_id=?"),
        scalar("SELECT count(*) FROM focus_sessions WHERE user_id=?"),
        int(scalar("SELECT sum(minutes) FROM focus_sessions WHERE user_id=?")),
        scalar("SELECT count(DISTINCT task_id) FROM task_activity WHERE user_id=? AND status='Done'"),
        scalar("SELECT count(*) FROM habit_logs WHERE user_id=?"),
        best,
        scalar("SELECT count(*) FROM goals WHERE user_id=? AND target>0 AND progress>=target"),
    )
    for (key, _, _, target), value in zip(BADGES, values):
        if value >= target:
            c.execute("INSERT OR IGNORE INTO achievement_awards(user_id,badge_key) VALUES(?,?)", (uid, key))
    earned = dict(c.execute("SELECT badge_key,earned FROM achievement_awards WHERE user_id=?", (uid,)))
    return [{"key": key, "name": name, "description": description, "target": target,
             "progress": min(value, target), "earned": earned.get(key)}
            for (key, name, description, target), value in zip(BADGES, values)]


def weekly(c, uid, today):
    day = date.fromisoformat(today[:10])
    start = day - timedelta(days=day.weekday())
    end = start + timedelta(days=7)
    bounds = (uid, start.isoformat(), end.isoformat())
    focus = c.execute("SELECT count(*),coalesce(sum(minutes),0) FROM focus_sessions WHERE user_id=? AND substr(started,1,10)>=? AND substr(started,1,10)<?", bounds).fetchone()
    tasks = c.execute("SELECT count(DISTINCT task_id) FROM task_activity WHERE user_id=? AND status='Done' AND substr(changed,1,10)>=? AND substr(changed,1,10)<?", bounds).fetchone()[0]
    habits = c.execute("SELECT count(*) FROM habit_logs WHERE user_id=? AND day>=? AND day<?", bounds).fetchone()[0]
    report = c.execute("SELECT report,created FROM weekly_reports WHERE user_id=? AND week_start=?", (uid, start.isoformat())).fetchone()
    return {"week_start": start.isoformat(), "week_end": (end-timedelta(days=1)).isoformat(),
            "metrics": {"focus_sessions": focus[0], "focus_minutes": round(focus[1], 1),
                        "completed_tasks": tasks, "habit_checkins": habits},
            "report": report["report"] if report else None,
            "created": report["created"] if report else None}


def admin_metrics(c):
    today = datetime.now(timezone.utc).date()
    days = []
    for offset in range(6, -1, -1):
        day = (today - timedelta(days=offset)).isoformat()
        count = c.execute("SELECT count(*) FROM daily_visits WHERE day=?", (day,)).fetchone()[0]
        views = c.execute("SELECT views FROM site_page_views WHERE day=?", (day,)).fetchone()
        days.append({"day": day, "active_users": count, "page_views": views[0] if views else 0})
    def count(sql):
        return c.execute(sql).fetchone()[0]
    return {"users": count("SELECT count(*) FROM users WHERE demo=0"),
            "registrations_today": c.execute("SELECT count(*) FROM users WHERE demo=0 AND substr(created,1,10)=?", (today.isoformat(),)).fetchone()[0],
            "tasks": count("SELECT count(*) FROM tasks"),
            "focus_sessions": count("SELECT count(*) FROM focus_sessions"),
            "page_views_today": days[-1]["page_views"], "days": days, "database": "healthy"}
