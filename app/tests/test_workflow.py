import os
import sys
import tempfile
import unittest
import uuid
from datetime import datetime
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import server
import workflow_ai
from wsgi_client import WsgiClient


class WorkflowTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.db = patch.object(server, "DB", Path(self.tmp.name) / "test.sqlite3")
        self.db.start()
        self.addCleanup(self.db.stop)
        server.migrate()
        server.attempts.clear()
        self.client = WsgiClient()
        self.client.register()
        self.other = WsgiClient()
        self.other.register("other@example.edu")
        self.clock = patch.object(server, "stamp", return_value="2027-01-04T09:00")
        self.clock.start()
        self.addCleanup(self.clock.stop)
        self.request = {"goal": "Database exam", "kind": "Exam",
                        "deadline": "2027-01-06T18:00", "daily_minutes": 60,
                        "course_id": None, "use_ai": False}

    def preview(self, **changes):
        status, result = self.client.call("workflow/preview", {**self.request, **changes})
        self.assertEqual(status, 200, result)
        return result

    def payload(self, plan):
        return {"request_key": str(uuid.uuid4()), "request": plan["request"],
                "tasks": plan["tasks"],
                "slots": [{k: s[k] for k in ("task_index", "start", "end")} for s in plan["slots"]]}

    def test_review_then_atomic_idempotent_save(self):
        self.assertEqual(WsgiClient().call("workflow/preview", self.request)[0], 401)
        plan = self.preview()
        self.assertEqual(plan["source"], "template")
        self.assertEqual(len(plan["tasks"]), 5)
        self.assertTrue(plan["slots"])
        self.assertEqual(len(self.client.call("state")[1]["tasks"]), 0)
        body = self.payload(plan)
        status, state = self.client.call("workflow/apply", body)
        self.assertEqual(status, 200, state)
        self.assertEqual(len(state["tasks"]), 5)
        self.assertEqual(len(state["events"]), len(body["slots"]))
        self.assertTrue(all(e["task_id"] for e in state["events"]))
        status, repeated = self.client.call("workflow/apply", body)
        self.assertEqual(status, 200)
        self.assertEqual(len(repeated["tasks"]), 5)
        self.assertEqual(self.other.call("state")[1]["tasks"], [])

    def test_calendar_recurrence_and_conflict_rollback(self):
        self.client.call("events", {"title": "Class", "kind": "Class", "start": "2027-01-04T09:00",
                                    "end": "2027-01-04T10:00", "recurrence": "Daily"})
        plan = self.preview()
        for slot in plan["slots"]:
            self.assertFalse(slot["start"][11:] < "10:00")
        body = self.payload(plan)
        body["slots"][0].update(start="2027-01-04T09:00", end="2027-01-04T09:10")
        status, error = self.client.call("workflow/apply", body)
        self.assertEqual(status, 400, error)
        state = self.client.call("state")[1]
        self.assertEqual(state["tasks"], [])
        self.assertEqual(len(state["events"]), 1)

    def test_validation_and_ownership(self):
        _, state = self.other.call("courses", {"title": "Private"})
        course = state["courses"][0]["id"]
        for changes in ({"course_id": course}, {"daily_minutes": 1}, {"deadline": "2026-01-01T12:00"},
                        {"deadline": "2028-01-01T12:00"}, {"goal": ""}, {"kind": "Unknown"}):
            self.assertEqual(self.client.call("workflow/preview", {**self.request, **changes})[0], 400)
        body = self.payload(self.preview())
        body["slots"][0]["end"] = "2027-01-04T15:00"
        self.assertEqual(self.client.call("workflow/apply", body)[0], 400)
        self.assertFalse(self.client.call("state")[1]["tasks"])

    def test_optional_ai_and_fallback(self):
        with patch.dict(os.environ, {"AI_API_KEY": "test"}), patch.object(server, "get_provider") as provider:
            provider.return_value.generate.return_value = {"answer": "Plan", "tasks": [
                {"title": "Practice SQL", "duration": 30, "priority": "High"}]}
            plan = self.preview(use_ai=True)
            self.assertEqual(plan["source"], "ai")
            context = provider.return_value.generate.call_args.args[1]
            self.assertEqual(set(context), {"goal", "kind", "deadline", "daily_minutes"})
            provider.return_value.generate.side_effect = RuntimeError("Unavailable")
            plan = self.preview(use_ai=True)
            self.assertEqual(plan["source"], "template")
            self.assertTrue(plan["notice"])
        with patch.dict(os.environ, {"AI_API_KEY": ""}):
            self.assertTrue(self.preview(use_ai=True)["notice"])

    def test_bounds_and_selected_blocks(self):
        plan = self.preview(daily_minutes=30)
        self.assertTrue(all(s["minutes"] <= 45 for s in plan["slots"]))
        body = self.payload(plan)
        body["slots"] = []
        status, state = self.client.call("workflow/apply", body)
        self.assertEqual(status, 200)
        self.assertEqual(len(state["tasks"]), 5)
        self.assertEqual(state["events"], [])


if __name__ == "__main__":
    unittest.main()
