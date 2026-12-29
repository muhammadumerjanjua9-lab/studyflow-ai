import os
import sys
import tempfile
import unittest
from datetime import timedelta, date
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import server
import phase3
from wsgi_client import WsgiClient


class Phase3Tests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.db = patch.object(server, "DB", Path(self.tmp.name) / "test.sqlite3")
        self.db.start()
        self.addCleanup(self.db.stop)
        server.migrate()
        server.attempts.clear()
        self.a, self.b = WsgiClient(), WsgiClient()
        _, state = self.a.register("a@example.edu")
        self.uid = state["profile"]["user_id"]
        self.b.register("b@example.edu")

    def test_admin_requires_host_grant_and_is_aggregate(self):
        self.assertEqual(WsgiClient().call("admin")[0], 401)
        self.assertEqual(self.a.call("admin")[0], 403)
        with server.conn() as c:
            c.execute("UPDATE users SET is_admin=1 WHERE id=?", (self.uid,))
        WsgiClient().request("/")
        WsgiClient().request("/")
        status, data = self.a.call("admin")
        self.assertEqual(status, 200)
        self.assertEqual(data["users"], 2)
        self.assertEqual(len(data["days"]), 7)
        self.assertEqual(data["days"][-1]["active_users"], 2)
        self.assertEqual(data["page_views_today"], 2)
        self.assertNotIn("example.edu", str(data))
        self.assertEqual(self.b.call("admin")[0], 403)
        with server.conn() as c:
            c.execute("UPDATE users SET is_admin=0 WHERE id=?", (self.uid,))
        self.assertEqual(self.a.call("admin")[0], 403)

    def test_badges_streak_persistence_and_isolation(self):
        with server.conn() as c:
            for offset in range(3):
                day = (date.today() - timedelta(days=offset)).isoformat()
                c.execute("INSERT INTO focus_sessions(user_id,minutes,started) VALUES(?,?,?)",
                          (self.uid, 25, day + "T10:00"))
        _, state = self.a.call("state")
        badges = {b["key"]: b for b in state["achievements"]}
        self.assertTrue(badges["focus_streak"]["earned"])
        self.assertTrue(badges["focus_hour"]["earned"])
        self.assertFalse(any(b["earned"] for b in self.b.call("state")[1]["achievements"]))
        with server.conn() as c:
            c.execute("DELETE FROM focus_sessions WHERE user_id=?", (self.uid,))
        badges = {b["key"]: b for b in self.a.call("state")[1]["achievements"]}
        self.assertTrue(badges["focus_streak"]["earned"])

    def test_weekly_report_is_scoped_and_ai_uses_only_totals(self):
        today = server.stamp()
        self.a.call("focus_sessions", {"minutes": 30, "started": today})
        self.b.call("focus_sessions", {"minutes": 50, "started": today})
        status, report = self.a.call("weekly-report")
        self.assertEqual(status, 200)
        self.assertEqual(report["metrics"]["focus_minutes"], 30)
        with patch.dict(os.environ, {"AI_API_KEY": ""}):
            self.assertEqual(self.a.call("weekly-report", {})[0], 400)
        with patch.dict(os.environ, {"AI_API_KEY": "test"}), patch.object(server, "get_provider") as provider:
            provider.return_value.generate.return_value = {"answer": "Keep going.", "tasks": []}
            status, result = self.a.call("weekly-report", {})
            self.assertEqual(status, 200)
            self.assertEqual(result["report"], "Keep going.")
            context = provider.return_value.generate.call_args.args[1]
            self.assertEqual(set(context), {"week_start", "metrics"})
            self.a.call("weekly-report", {})
            self.assertEqual(provider.return_value.generate.call_count, 1)
        self.assertIsNone(self.b.call("weekly-report")[1]["report"])

    def test_public_pwa_assets(self):
        for path in ("/manifest.webmanifest", "/sw.js", "/offline.html", "/icon-192.png", "/icon-512.png"):
            status, headers, body = self.a.request(path)
            self.assertEqual(status, 200, path)
            if path.endswith(".png"):
                self.assertTrue(body.startswith(b"\x89PNG\r\n\x1a\n"))


if __name__ == "__main__":
    unittest.main()
