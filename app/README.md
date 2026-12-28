# StudyFlow AI

A responsive student productivity workspace built with semantic HTML, custom CSS, ES modules, Bootstrap 5.3, Chart.js, FullCalendar, Python and SQLite.

## Run locally

Requirements are Python 3.11 or newer and a system timezone database. Node 20 or newer is optional for the scheduler tests.

```sh
cd app
python3 server.py
```

Open [http://127.0.0.1:8000](http://127.0.0.1:8000). The first visit creates an isolated, labeled demo workspace with sample records. Use **Create account** for a separate empty workspace and follow the setup wizard. Demo data is not transferred to a new account. Sign in from the account menu or the registration screen.

The server creates and migrates `studyflow.sqlite3` automatically. Browser libraries are included locally, so the application runs without a frontend build or internet access. The local HTTP server is intended for development.

## Configuration

Copy `.env.example` to `.env` in this directory. Environment variables take precedence over the file. Keep the file and database private.

| Variable | Purpose |
| --- | --- |
| `STUDYFLOW_DB` | SQLite path, relative to the app directory unless absolute |
| `HOST`, `PORT` | Development server binding |
| `COOKIE_SECURE` | Set to `1` behind HTTPS |
| `AI_API_KEY` | Server-side provider credential |
| `AI_BASE_URL`, `AI_MODEL` | OpenAI-compatible chat-completions endpoint and model |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `MAIL_FROM` | STARTTLS email delivery for password recovery |
| `PUBLIC_URL` | Public origin used in reset links |

AI requests require a configured provider supporting JSON response format. The assistant sends the signed-in user's task, course, calendar, habit, goal and focus context to the configured provider when requested. Profile details, notes, notification history and prior AI conversations are excluded. AI suggestions require review before tasks are saved. Without a key the assistant displays setup guidance. Password recovery requires SMTP configuration and a reachable public URL.

## Tests

From the repository root

```sh
python3 -m unittest discover -s app/tests -v
TZ=UTC node --test app/tests/scheduler.test.mjs
```

See [the test report](docs/TESTING.md) for scope and limitations. Screenshots are in [docs/screenshots](docs/screenshots).

## Documentation

- [Architecture and implementation plan](docs/ARCHITECTURE.md)
- [Feature guide](docs/FEATURES.md)
- [Competitor research](docs/RESEARCH.md)
- [Deployment](docs/DEPLOYMENT.md)
- [Testing report](docs/TESTING.md)

## Source layout

- `static/` contains the application, reusable UI helpers and scheduling module.
- `static/vendor/` contains pinned browser libraries and their licenses.
- `server.py` contains HTTP routes, authentication, validation and persistence.
- `ai_service.py` defines the provider interface and structured response validation.
- `migrations/` contains ordered SQL migrations.
- `wsgi.py` exposes the application for a production WSGI server.
- `tests/` contains API and scheduling tests.
