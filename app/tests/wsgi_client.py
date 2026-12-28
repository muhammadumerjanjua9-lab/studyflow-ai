"""In-process WSGI test client, including response cookies."""
import io
import json
from http.cookies import SimpleCookie
from urllib.parse import urlsplit
from wsgiref.util import setup_testing_defaults


class WsgiClient:
    def __init__(self):
        self.cookies = {}

    def request(self, path, data=None, origin=None):
        from wsgi import application

        url = urlsplit(path)
        env = {}
        setup_testing_defaults(env)
        body = json.dumps(data).encode() if data is not None else b""
        env.update({
            "REQUEST_METHOD": "POST" if data is not None else "GET",
            "PATH_INFO": url.path, "QUERY_STRING": url.query,
            "HTTP_HOST": "localhost", "CONTENT_TYPE": "application/json",
            "CONTENT_LENGTH": str(len(body)), "wsgi.input": io.BytesIO(body),
            "HTTP_COOKIE": "; ".join(f"{k}={v}" for k, v in self.cookies.items()),
        })
        if origin:
            env["HTTP_ORIGIN"] = origin
        response = {}

        def start(status, headers, exc_info=None):
            response.update(status=int(status.split()[0]), headers=headers)

        result = b"".join(application(env, start))
        for key, value in response["headers"]:
            if key.lower() == "set-cookie":
                cookie = SimpleCookie(value)
                for name, morsel in cookie.items():
                    if morsel["max-age"] == "0":
                        self.cookies.pop(name, None)
                    else:
                        self.cookies[name] = morsel.value
        return response["status"], response["headers"], result

    def call(self, path, data=None, origin=None):
        status, _, body = self.request("/api/" + path, data, origin)
        return status, json.loads(body)

    def register(self, email="student@example.edu"):
        return self.call("register", {"name": "Student", "email": email,
                                      "password": "correct horse battery"})
