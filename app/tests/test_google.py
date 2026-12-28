import os
import io
import json
import sys
import tempfile
import unittest
from pathlib import Path
from urllib.parse import parse_qs, urlsplit, urlencode
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import server
from wsgi_client import WsgiClient


class GoogleTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.old_db = server.DB
        server.DB = Path(self.tmp.name) / "test.sqlite3"
        server.migrate()
        self.env = patch.dict(os.environ, {
            "GOOGLE_CLIENT_ID": "test-client", "GOOGLE_CLIENT_SECRET": "test-secret",
            "PUBLIC_URL": "https://example.test",
        })
        self.env.start()
        self.client = WsgiClient()

    def tearDown(self):
        self.env.stop()
        server.DB = self.old_db
        self.tmp.cleanup()

    def start(self):
        status, headers, _ = self.client.request("/auth/google/start")
        self.assertEqual(status, 302)
        url = dict(headers)["Location"]
        query = parse_qs(urlsplit(url).query)
        self.assertEqual(query["redirect_uri"], ["https://example.test/auth/google/callback"])
        self.assertEqual(query["code_challenge_method"], ["S256"])
        return query["state"][0]

    def callback(self, state):
        status, headers, _ = self.client.request("/auth/google/callback?" + urlencode(
            {"state": state, "code": "test-code"}))
        self.assertEqual(status, 302)
        return dict(headers)["Location"]

    def test_create_and_reuse_identity(self):
        identity = {"sub": "google-123", "email": "student@example.edu", "name": "Student"}
        state = self.start()
        with patch.object(server.google_auth, "fetch_identity", return_value=identity):
            self.assertEqual(self.callback(state), "/?google=success")
            _, data = self.client.call("state")
            self.assertEqual(data["profile"]["google_linked"], 1)
            self.assertEqual(data["profile"]["password_enabled"], 0)
            self.assertIn("google_error", self.callback(state))
            state = self.start()
            self.assertEqual(self.callback(state), "/?google=success")
            _, again = self.client.call("state")
            self.assertEqual(again["profile"]["user_id"], data["profile"]["user_id"])

    def test_existing_email_requires_authenticated_link(self):
        self.client.register()
        identity = {"sub": "google-456", "email": "student@example.edu"}
        state = self.start()
        with patch.object(server.google_auth, "fetch_identity", return_value=identity):
            self.assertEqual(self.callback(state), "/?google_error=link_required")
            status, result = self.client.call("google/link", {})
            self.assertEqual(status, 200)
            state = parse_qs(urlsplit(result["url"]).query)["state"][0]
            self.assertEqual(self.callback(state), "/?google=linked")
        self.assertEqual(self.client.call("state")[1]["profile"]["google_linked"], 1)

    def test_callback_sets_session_cookie_for_redirect(self):
        state = self.start()
        identity = {"sub": "google-cookie", "email": "cookie@example.edu"}
        with patch.object(server.google_auth, "fetch_identity", return_value=identity):
            status, headers, _ = self.client.request(
                "/auth/google/callback?" + urlencode({"state": state, "code": "test-code"})
            )
        self.assertEqual(status, 302)
        self.assertEqual(dict(headers)["Location"], "/?google=success")
        cookies = [v for k, v in headers if k == "Set-Cookie" and v.startswith("sf_session=")]
        self.assertEqual(len(cookies), 1)
        self.assertIn("HttpOnly", cookies[0])
        self.assertIn("SameSite=Lax", cookies[0])
        self.assertEqual(self.client.call("state")[0], 200)

    def test_provider_failure_and_cancel_are_visible(self):
        state = self.start()
        with patch.object(server.google_auth, "fetch_identity", side_effect=OSError("offline")):
            self.assertEqual(self.callback(state), "/?google_error=provider")
        status, headers, _ = self.client.request("/auth/google/callback?error=access_denied")
        self.assertEqual(status, 302)
        self.assertEqual(dict(headers)["Location"], "/?google_error=cancelled")

    def test_state_and_link_mismatch(self):
        state = self.start()
        with patch.object(server.google_auth, "fetch_identity") as fetch:
            self.assertIn("google_error", self.callback("wrong"))
            fetch.assert_not_called()
        self.client.register()
        status, result = self.client.call("google/link", {})
        self.assertEqual(status, 200)
        state = parse_qs(urlsplit(result["url"]).query)["state"][0]
        with patch.object(server.google_auth, "fetch_identity", return_value={
            "sub": "different", "email": "other@example.edu",
        }):
            self.assertEqual(self.callback(state), "/?google_error=link_mismatch")
        self.assertEqual(self.client.call("state")[1]["profile"]["google_linked"], 0)

    def test_unconfigured(self):
        with patch.dict(os.environ, {"GOOGLE_CLIENT_ID": ""}):
            self.assertFalse(self.client.call("auth-config")[1]["google_configured"])
            self.assertEqual(self.client.request("/auth/google/start")[0], 302)

    def test_userinfo_requires_verified_email(self):
        responses = [
            io.BytesIO(json.dumps({"access_token": "test-token"}).encode()),
            io.BytesIO(json.dumps({"sub": "123", "email": "a@example.edu",
                                   "email_verified": False}).encode()),
        ]
        with patch.object(server.google_auth.urllib.request, "urlopen", side_effect=responses):
            with self.assertRaisesRegex(ValueError, "verified identity"):
                server.google_auth.fetch_identity("code", "verifier")


if __name__ == "__main__":
    unittest.main()
