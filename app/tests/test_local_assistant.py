import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import server
import train_assistant as training
from wsgi_client import WsgiClient


class LocalModelTests(unittest.TestCase):
    def test_reproducible_training_and_heldout_evaluation(self):
        examples = json.loads(training.DATA.read_text())
        model = training.train(examples)
        saved = json.loads(training.MODEL.read_text())
        self.assertEqual(model, saved)
        result = training.evaluate(saved, examples)
        self.assertEqual(result["total"], 27)
        self.assertGreaterEqual(result["accuracy"], 0.8)
        for split in examples.values():
            self.assertFalse(set(split["train"]) & set(split["test"]))

    def test_unknown_text_abstains(self):
        model = json.loads(training.MODEL.read_text())
        for text in ("zxqv blorpt yyy", "", "zzzzzzzzzz"):
            self.assertEqual(training.predict(model, text)[0], "outside")


class LocalAssistantApiTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        p = patch.object(server, "DB", Path(self.tmp.name) / "test.sqlite3")
        p.start()
        self.addCleanup(p.stop)
        server.migrate()
        server.attempts.clear()
        self.a, self.b = WsgiClient(), WsgiClient()
        self.a.register()
        self.b.register("other@example.edu")

    def ask(self, prompt, **extra):
        code, result = self.a.call("ai", {"prompt": prompt, **extra})
        self.assertEqual(code, 200, result)
        return result

    def test_local_works_without_key_and_never_calls_hosted(self):
        with patch.object(server, "get_provider", side_effect=AssertionError("Network called")):
            r = self.ask("Create a study plan for my exam")
        self.assertEqual(r["intent"], "plan")
        self.assertEqual(len(r["tasks"]), 3)
        self.assertEqual(self.a.call("state")[1]["tasks"], [])
        self.assertEqual(len(self.a.call("state")[1]["ai_interactions"]), 1)
        self.assertEqual(self.b.call("state")[1]["ai_interactions"], [])

    def test_tasks_and_courses_are_scoped(self):
        self.a.call("courses", {"title": "Databases"})
        self.a.call("tasks", {"title": "My public task", "priority": "High"})
        self.b.call("tasks", {"title": "Other private task", "priority": "High"})
        r = self.ask("Show my unfinished tasks")
        self.assertIn("My public task", r["answer"])
        self.assertNotIn("Other private task", r["answer"])
        self.assertIn("Databases", self.ask("List my courses")["answer"])

    def test_focus_habits_calendar_and_progress(self):
        with patch.object(server, "stamp", return_value="2027-01-04T09:00"):
            self.a.call("focus_sessions", {"minutes": 25, "started": "2027-01-04T08:00"})
            self.b.call("focus_sessions", {"minutes": 90, "started": "2027-01-04T08:00"})
            self.a.call("habits", {"title": "Read", "target": 2})
            self.a.call("events", {"title": "Daily class", "kind": "Class",
                "start": "2027-01-01T10:00", "end": "2027-01-01T11:00", "recurrence": "Daily"})
            self.b.call("events", {"title": "Private meeting", "kind": "Class",
                "start": "2027-01-04T12:00", "end": "2027-01-04T13:00"})
            self.assertIn("25 focus minutes", self.ask("How much focus time did I log")["answer"])
            self.assertIn("Read", self.ask("Show my habits")["answer"])
            calendar = self.ask("Show my calendar")["answer"]
            self.assertIn("2027-01-04T10:00", calendar)
            self.assertNotIn("Private meeting", calendar)
            self.assertIn("25 focus minutes", self.ask("Give me a weekly study report")["answer"])

    def test_auth_validation_fallback_and_hosted_opt_in(self):
        self.assertEqual(WsgiClient().call("ai", {"prompt": "Show my calendar"})[0], 401)
        self.assertEqual(self.a.call("ai", {"prompt": "hello", "engine": "unknown"})[0], 400)
        self.assertEqual(self.a.call("ai", {"prompt": " "})[0], 400)
        self.assertEqual(self.ask("What is the weather in Paris")["intent"], "outside")
        with patch.object(server, "ai_call", return_value={"answer": "Hosted", "tasks": []}) as hosted:
            self.assertEqual(self.ask("Show my calendar", engine="hosted")["answer"], "Hosted")
            hosted.assert_called_once()


if __name__ == "__main__":
    unittest.main()
