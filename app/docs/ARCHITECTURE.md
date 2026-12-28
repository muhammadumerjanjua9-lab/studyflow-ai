# Architecture and implementation plan

## Repository assessment

The supplied workspace contained no application source or dependency manifest. Python 3.14 and Node 24 were available. The implementation uses the Python standard library for development and SQLite for relational storage. Bootstrap, Chart.js and FullCalendar are vendored at pinned versions. This keeps the course's HTML, CSS and JavaScript visible and avoids a required build step.

## System

The browser loads semantic HTML, custom design tokens and ES modules. The workspace calls same-origin JSON endpoints. The server validates inputs, resolves the session, checks ownership of every record and linked entity, and writes through parameterized SQL. SQLite runs in WAL mode with foreign keys enabled. Ordered migrations are tracked in `schema_migrations`.

Users own profiles, semesters, courses, tasks, events, habits, notes, goals and focus sessions. Related records use foreign keys. Task activity and note history preserve changes. Session and password-reset tokens are stored as hashes. Passwords use salted scrypt. Session cookies are HttpOnly and SameSite Strict. HTTPS deployments must enable Secure cookies.

The scheduler is a deterministic browser module. It considers deadlines, priority, dependencies, recorded work, existing study blocks, availability, and breaks. It returns reviewable proposals and reports work that cannot fit. The server checks overlaps and writes accepted blocks atomically. Recurring events are expanded for display and conflict checks. Recurring tasks create the next occurrence on completion.

The AI service exposes a provider protocol. The included implementation supports OpenAI-compatible chat completions. Responses are validated before being presented for review. The network call occurs outside the SQLite write lock.

## Implementation sequence

1. Inspect the workspace and compare student planning workflows.
2. Define the data model, security boundaries and responsive design system.
3. Build authentication, onboarding, migrations and persistent APIs.
4. Connect task, course, note, habit, goal and focus workflows.
5. Add calendar views, conflict detection and reviewable scheduling.
6. Connect the optional AI provider, analytics and in-app reminders.
7. Exercise API and scheduling tests, inspect desktop and mobile screens, and document deployment.

## Operational boundaries

The server is designed for a small single-instance deployment. SQLite serializes writers. The development server and in-process rate limits are unsuitable as the only public-facing controls. Use a production WSGI server, TLS reverse proxy, request limits, backups and monitoring. For high write concurrency, migrate persistence to a managed relational database and shared rate-limit storage.
