import sys
import tempfile
import unittest
import uuid
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import server
from wsgi_client import WsgiClient


class WorkflowHistoryTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        for p in (patch.object(server, "DB", Path(self.tmp.name) / "test.sqlite3"),
                  patch.object(server, "stamp", return_value="2027-01-04T09:00")):
            p.start()
            self.addCleanup(p.stop)
        server.migrate()
        server.attempts.clear()
        self.clock = patch.object(server, "stamp", return_value="2027-01-04T09:00")
        self.time = self.clock.start()
        self.addCleanup(self.clock.stop)
        self.a, self.b = WsgiClient(), WsgiClient()
        self.a.register()
        self.b.register("other@example.edu")

    def create(self):
        code, plan = self.a.call("workflow/preview", {
            "goal": "Exam", "kind": "Exam", "deadline": "2027-01-07T18:00",
            "daily_minutes": 60, "course_id": None})
        self.assertEqual(code, 200)
        body = {"request_key": str(uuid.uuid4()), "request": plan["request"],
                "tasks": plan["tasks"], "slots": plan["slots"], "source": plan["source"]}
        self.assertEqual(self.a.call("workflow/apply", body)[0], 200)
        return self.a.call("workflow/runs")[1]["runs"][0]["id"]

    def preview(self, ident, deadline="2027-01-09T18:00"):
        return self.a.call("workflow/replan/preview", {"run_id": ident, "deadline": deadline})

    def apply(self, ident, plan, slots=None):
        return {"run_id": ident, "deadline": plan["request"]["deadline"],
                "request_key": str(uuid.uuid4()),
                "slots": slots if slots is not None else [
                    {"task_id": plan["tasks"][s["task_index"]]["task_id"],
                     "start": s["start"], "end": s["end"]} for s in plan["slots"]]}

    def test_templates_history_and_account_isolation(self):
        self.assertEqual(WsgiClient().call("workflow/runs")[0], 401)
        initial = self.a.call("workflow/runs")[1]
        self.assertEqual(len(initial["templates"]), 4)
        self.assertEqual(initial["runs"], [])
        ident = self.create()
        detail = self.a.call(f"workflow/runs/{ident}")[1]
        self.assertEqual(detail["progress"]["total"], 5)
        self.assertEqual(detail["updates"][0]["action"], "created")
        self.assertEqual(self.b.call("workflow/runs")[1]["runs"], [])
        self.assertEqual(self.b.call(f"workflow/runs/{ident}")[0], 404)
        self.assertEqual(self.b.call("workflow/archive", {"run_id": ident, "archived": True})[0], 400)
        self.assertEqual(self.b.call("workflow/replan/preview", {
            "run_id": ident, "deadline": "2027-01-09T18:00"})[0], 400)
        self.assertEqual(self.a.call("workflow/runs/not-a-number")[0], 404)

    def test_archive_restore_and_audit(self):
        ident = self.create()
        for archived in (True, True, False):
            self.assertEqual(self.a.call("workflow/archive", {"run_id": ident, "archived": archived})[0], 200)
            if archived:
                self.assertEqual(self.preview(ident)[0], 400)
        d = self.a.call(f"workflow/runs/{ident}")[1]
        self.assertEqual([u["action"] for u in d["updates"]], ["restored", "archived", "created"])
        self.assertEqual(self.a.call("workflow/archive", {"run_id": ident, "archived": 1})[0], 400)

    def test_replan_preserves_future_and_is_idempotent(self):
        ident = self.create()
        before = self.a.call(f"workflow/runs/{ident}")[1]
        self.time.return_value = "2027-01-05T10:00"
        code, plan = self.preview(ident)
        self.assertEqual(code, 200, plan)
        self.assertTrue(plan["slots"])
        self.assertGreater(plan["past_uncompleted_blocks"], 0)
        self.assertEqual(self.a.call(f"workflow/runs/{ident}")[1]["deadline"], before["deadline"])
        payload = self.apply(ident, plan)
        self.assertEqual(self.a.call("workflow/replan/apply", payload)[0], 200)
        self.assertEqual(self.a.call("workflow/replan/apply", payload)[0], 200)
        after = self.a.call(f"workflow/runs/{ident}")[1]
        self.assertEqual(len(after["tasks"]), len(before["tasks"]))
        self.assertEqual(len(after["blocks"]), len(before["blocks"]) + len(payload["slots"]))
        self.assertEqual(after["updates"][0]["action"], "replanned")
        self.assertEqual(sum(u["action"] == "replanned" for u in after["updates"]), 1)
        self.assertEqual(after["deadline"], plan["request"]["deadline"])

    def test_conflict_rolls_back_all_changes(self):
        ident = self.create()
        self.time.return_value = "2027-01-05T10:00"
        _, plan = self.preview(ident)
        payload = self.apply(ident, plan)
        s = payload["slots"][-1]
        self.assertEqual(self.a.call("events", {"title": "New class", "kind": "Class",
            "start": s["start"], "end": s["end"]})[0], 200)
        before = self.a.call(f"workflow/runs/{ident}")[1]
        self.assertEqual(self.a.call("workflow/replan/apply", payload)[0], 400)
        after = self.a.call(f"workflow/runs/{ident}")[1]
        self.assertEqual(after, before)

    def test_invalid_deadline_foreign_task_and_overlap(self):
        ident = self.create()
        other_state = self.b.call("tasks", {"title": "Private", "duration": 30})[1]
        foreign = other_state["tasks"][0]["id"]
        self.time.return_value = "2027-01-05T10:00"
        self.assertEqual(self.preview(ident, "2027-01-05T11:00")[0], 400)
        _, plan = self.preview(ident)
        p = self.apply(ident, plan)
        p["slots"][0]["task_id"] = foreign
        self.assertEqual(self.a.call("workflow/replan/apply", p)[0], 400)
        p = self.apply(ident, plan)
        p["slots"].append(dict(p["slots"][0]))
        self.assertEqual(self.a.call("workflow/replan/apply", p)[0], 400)

    def test_logged_minutes_and_future_blocks_reduce_recovery(self):
        ident = self.create()
        detail = self.a.call(f"workflow/runs/{ident}")[1]
        task = detail["tasks"][0]
        self.assertEqual(self.a.call(f"tasks/{task['id']}", {"actual": 20})[0], 200)
        self.time.return_value = "2027-01-05T10:00"
        code, plan = self.preview(ident)
        self.assertEqual(code, 200)
        for t in plan["tasks"]:
            original = next(x for x in self.a.call(f"workflow/runs/{ident}")[1]["tasks"] if x["id"] == t["task_id"])
            future = sum(int((server.datetime.fromisoformat(b["end"]) - server.datetime.fromisoformat(b["start"])).total_seconds() // 60)
                         for b in detail["blocks"] if b["task_id"] == t["task_id"] and b["end"] > self.time.return_value)
            self.assertLessEqual(t["duration"], max(0, original["duration"] - original["actual"] - future))

    def test_recovery_respects_daily_budget_and_calendar(self):
        ident = self.create()
        self.time.return_value = "2027-01-05T10:00"
        code, plan = self.preview(ident)
        self.assertEqual(code, 200)
        detail = self.a.call(f"workflow/runs/{ident}")[1]
        from collections import defaultdict
        minutes = defaultdict(int)
        for b in detail["blocks"] + plan["slots"]:
            if b["end"] <= self.time.return_value:
                continue
            start, end = (server.datetime.fromisoformat(b[k]) for k in ("start", "end"))
            minutes[start.date()] += int((end-start).total_seconds() // 60)
        self.assertTrue(all(n <= 60 for n in minutes.values()))
        payload = self.apply(ident, plan)
        self.assertEqual(self.a.call("workflow/replan/apply", payload)[0], 200)
        _, again = self.preview(ident)
        self.assertLessEqual(sum(t["duration"] for t in again["tasks"]),
                             sum(t["duration"] for t in plan["tasks"]))

    def test_stale_completion_rejected_without_mutation(self):
        ident = self.create()
        self.time.return_value = "2027-01-05T10:00"
        _, plan = self.preview(ident)
        payload = self.apply(ident, plan)
        task_id = payload["slots"][0]["task_id"]
        self.a.call(f"tasks/{task_id}", {"status": "Done"})
        before = self.a.call(f"workflow/runs/{ident}")[1]
        self.assertEqual(self.a.call("workflow/replan/apply", payload)[0], 400)
        self.assertEqual(self.a.call(f"workflow/runs/{ident}")[1], before)

    def test_completed_and_deleted_tasks_are_excluded(self):
        ident = self.create()
        d = self.a.call(f"workflow/runs/{ident}")[1]
        done, deleted = d["tasks"][:2]
        self.assertEqual(self.a.call(f"tasks/{done['id']}", {"status": "Done"})[0], 200)
        self.assertEqual(self.a.call(f"tasks/{deleted['id']}", {"_delete": True})[0], 200)
        self.time.return_value = "2027-01-05T10:00"
        code, plan = self.preview(ident)
        self.assertEqual(code, 200)
        self.assertNotIn(done["id"], [t["task_id"] for t in plan["tasks"]])
        self.assertNotIn(deleted["id"], [t["task_id"] for t in plan["tasks"]])
        self.assertEqual(self.a.call(f"workflow/runs/{ident}")[1]["progress"]["total"], 4)


if __name__ == "__main__":
    unittest.main()
