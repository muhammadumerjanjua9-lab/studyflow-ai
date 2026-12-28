# Testing report

## Automated checks

The following passed on Python 3.14 and Node 24.

- Eight API integration tests cover registration, login, logout, invalid credentials, ownership, dependencies, recurrence, bulk updates, academic records, notes, habits, focus tracking, calendar conflicts, atomic scheduling and export.
- Four scheduler tests cover existing commitments, breaks, dependencies, unavailable time and duplicate study blocks.
- AI tests cover missing configuration, valid structured output, invalid output and rate-limit errors using a mocked provider.
- Password recovery and reset were tested with mocked SMTP delivery.
- JavaScript syntax and Python compilation checks passed.

## Browser checks

Headless Chrome was used to review desktop and mobile layouts and capture the screenshots in `screenshots/`. Browser navigation covered all workspace sections. The registration wizard, course creation, task creation, reviewed study scheduling, habit check-ins, theme switching, analytics, logout and login were exercised against Gunicorn. No browser runtime exceptions were observed during these flows.

## Production server

Gunicorn 23 was started with two workers and four threads per worker against an isolated SQLite database. Browser flows passed through the WSGI adapter.

## External services

A live AI provider and live SMTP server were not configured. Their integrations were tested with mocks. Validate credentials, provider compatibility, email delivery and HTTPS cookies in the target environment before deployment.

## Repeat browser smoke tests

Start a disposable local StudyFlow instance and Chrome with remote debugging on port 9222. Then run

```sh
STUDYFLOW_URL=http://127.0.0.1:8000 node app/tests/browser-smoke.mjs
```

This creates a test account and records. Use a disposable database. The script requires Node 22 or newer and a running Chrome debugging endpoint.
