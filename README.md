# StudyFlow AI

**Version 1.6.0** · [Release notes](CHANGELOG.md)

StudyFlow AI is a student productivity workspace for managing courses, assignments, exams, study time, habits and notes. It includes a reviewable scheduling engine and an optional AI study assistant.

## Quick start

Install Python 3.11 or newer. A system timezone database is required.

```sh
git clone https://github.com/muhammadumerjanjua9-lab/studyflow-ai.git
cd studyflow-ai/app
python3 server.py
```

Visit http://127.0.0.1:8000 to sign in or create an account. Press Ctrl+C to stop the server. Google sign-in requires OAuth credentials configured on the server.

## Architecture

The browser uses semantic HTML, custom CSS, ES modules, Bootstrap 5.3, Chart.js and FullCalendar. Python serves the application and JSON API. SQLite stores data through versioned SQL migrations. A provider interface connects optional AI requests to an OpenAI-compatible service.

## Configuration

Copy `app/.env.example` to `app/.env` and edit the values locally. The AI assistant requires a provider key and model. Password recovery requires SMTP and a public URL. Keep credentials and database files out of Git.

## Tests

From the repository root

```sh
python3 -m unittest discover -s app/tests -v
TZ=UTC node --test app/tests/scheduler.test.mjs
```

Node is needed for the scheduler tests. GitHub Actions runs syntax checks and automated tests on pushes and pull requests.

## Documentation

- [Application setup and source layout](app/README.md)
- [Software development life cycle and requirements](app/docs/SDLC.md)
- [Architecture and data design](app/docs/ARCHITECTURE.md)
- [Local assistant and training guide](app/docs/LOCAL_ASSISTANT.md)
- [Workflow AI guide](app/docs/WORKFLOW_AI.md)
- [Phase 3 features and administration](app/docs/PHASE_3.md)
- [Feature guide](app/docs/FEATURES.md)
- [Product research](app/docs/RESEARCH.md)
- [Testing report](app/docs/TESTING.md)
- [Deployment and operations](app/docs/DEPLOYMENT.md)
- [Google sign-in setup](app/docs/GOOGLE_SIGN_IN.md)
- [Interface screenshots](app/docs/screenshots)

## Deployment scope

The development server is for local use. For a small production installation, use the documented WSGI deployment with HTTPS, private persistent storage, backups and proxy rate limits. Live AI and SMTP delivery require external configuration and verification.
