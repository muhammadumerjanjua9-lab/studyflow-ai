"""Google OpenID Connect authorization-code flow with PKCE."""

import base64
import hashlib
import json
import os
import secrets
import urllib.parse
import urllib.request


def configured():
    return bool(os.getenv("GOOGLE_CLIENT_ID") and os.getenv("GOOGLE_CLIENT_SECRET")
                and os.getenv("PUBLIC_URL"))


def redirect_uri():
    return os.environ["PUBLIC_URL"].rstrip("/") + "/auth/google/callback"


def new_authorization():
    state = secrets.token_urlsafe(32)
    verifier = secrets.token_urlsafe(48)
    challenge = base64.urlsafe_b64encode(
        hashlib.sha256(verifier.encode()).digest()
    ).decode().rstrip("=")
    query = urllib.parse.urlencode({
        "client_id": os.environ["GOOGLE_CLIENT_ID"],
        "redirect_uri": redirect_uri(),
        "response_type": "code",
        "scope": "openid email profile",
        "state": state,
        "code_challenge": challenge,
        "code_challenge_method": "S256",
    })
    return state, verifier, "https://accounts.google.com/o/oauth2/v2/auth?" + query


def fetch_identity(code, verifier):
    data = urllib.parse.urlencode({
        "code": code,
        "client_id": os.environ["GOOGLE_CLIENT_ID"],
        "client_secret": os.environ["GOOGLE_CLIENT_SECRET"],
        "redirect_uri": redirect_uri(),
        "grant_type": "authorization_code",
        "code_verifier": verifier,
    }).encode()
    request = urllib.request.Request("https://oauth2.googleapis.com/token", data=data)
    with urllib.request.urlopen(request, timeout=15) as response:
        token = json.load(response).get("access_token")
    if not isinstance(token, str) or not token:
        raise ValueError("Missing Google access token")
    request = urllib.request.Request(
        "https://openidconnect.googleapis.com/v1/userinfo",
        headers={"Authorization": "Bearer " + token},
    )
    with urllib.request.urlopen(request, timeout=15) as response:
        info = json.load(response)
    if (not isinstance(info.get("sub"), str) or not info["sub"]
            or info.get("email_verified") is not True
            or not isinstance(info.get("email"), str)):
        raise ValueError("Google did not provide a verified identity")
    return info
