"""WSGI adapter for the same request handlers used by the local development server."""

from email.message import Message
from io import BytesIO

from server import Handler, migrate


class RequestHandler(Handler):
    def __init__(self, environ, body):
        self.path = environ.get("PATH_INFO", "/") + (
            "?" + environ["QUERY_STRING"] if environ.get("QUERY_STRING") else ""
        )
        self.headers = Message()
        for key, value in environ.items():
            if key.startswith("HTTP_"):
                self.headers[key[5:].replace("_", "-")] = value
        for key in ("CONTENT_TYPE", "CONTENT_LENGTH"):
            if environ.get(key):
                self.headers[key.replace("_", "-")] = environ[key]
        self.rfile = BytesIO(body)
        self.wfile = BytesIO()
        self.response_headers = []
        self.status = "200 OK"
        self.client_address = (environ.get("REMOTE_ADDR", ""), 0)

    def send_response(self, code, message=None):
        from http import HTTPStatus

        self.status = f"{code} {message or HTTPStatus(code).phrase}"

    def send_header(self, key, value):
        self.response_headers.append((key, value))

    def end_headers(self):
        self.send_header(
            "Content-Security-Policy",
            "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
        )
        self.send_header("Referrer-Policy", "same-origin")
        self.send_header("X-Content-Type-Options", "nosniff")

    def send_error(self, code, message=None, explain=None):
        self.send_response(code)
        self.send_header("Content-Type", "text/plain")
        self.end_headers()
        self.wfile.write((message or "Request failed").encode())


def application(environ, start_response):
    try:
        size = int(environ.get("CONTENT_LENGTH") or 0)
    except ValueError:
        size = 150001
    if size < 0 or size > 150000:
        start_response("413 Payload Too Large", [("Content-Type", "text/plain")])
        return [b"Request too large"]
    method = environ.get("REQUEST_METHOD", "GET")
    if method not in ("GET", "POST"):
        start_response("405 Method Not Allowed", [("Allow", "GET, POST")])
        return [b"Method not allowed"]
    handler = RequestHandler(environ, environ["wsgi.input"].read(size) if size else b"")
    getattr(handler, "do_" + method)()
    body = handler.wfile.getvalue()
    handler.send_header("Content-Length", str(len(body)))
    start_response(handler.status, handler.response_headers)
    return [body]


migrate()
