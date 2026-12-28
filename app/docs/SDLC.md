# StudyFlow AI software development life cycle

## 1. Purpose and scope

StudyFlow AI helps university students organize academic work and understand their study activity. The system combines tasks, courses, a calendar, focus sessions, habits, notes and goals. Students can request AI planning assistance and review suggestions before saving them.

The current implementation targets a small, single-instance deployment. Public hosting requires HTTPS, operational controls and configured external services. A distributed database, push notifications and institutional single sign-on are outside the current scope.

## 2. Development approach

The project follows an iterative SDLC. Each iteration defines a small set of requirements, designs the data and interface, implements the workflow, tests it and records the result. The phases below describe the work and the evidence available in this repository. They do not imply a formal external audit or production certification.

| Phase | Work performed | Evidence |
| --- | --- | --- |
| Planning | Inspect the initial workspace, identify students and define the product boundary | [Architecture](ARCHITECTURE.md), [Research](RESEARCH.md) |
| Requirements | Translate academic planning needs into testable workflows | Requirements and acceptance criteria below |
| Design | Model relational data, ownership, browser views and API boundaries | [Architecture](ARCHITECTURE.md), SQL migrations |
| Implementation | Build authentication, workspace modules, scheduling and optional AI integration | Server, browser modules and feature guide |
| Verification | Exercise API workflows, scheduler logic and browser flows | [Testing report](TESTING.md), automated tests |
| Deployment | Define local and WSGI startup, configuration and operational controls | [Deployment](DEPLOYMENT.md), CI workflow |
| Maintenance | Track defects, review changes, migrate data and retest releases | Git history, pull requests and maintenance process below |

## 3. Requirements analysis

### Stakeholders

Students are the primary users. An operator maintains hosting, configuration and backups. A developer maintains the application and reviews changes.

### Functional requirements

| ID | Requirement | Acceptance criteria |
| --- | --- | --- |
| FR-01 | Account access | A student can register, sign in and sign out. Invalid credentials are rejected. |
| FR-02 | Personal workspace | A user can change profile and study preferences. Records belonging to another user cannot be read or modified. |
| FR-03 | Academic planning | A student can create semesters, courses, assignments and exams and track their status. |
| FR-04 | Task management | Tasks support priority, dates, recurrence, dependencies, views, filtering and bulk actions. |
| FR-05 | Calendar | Events can be created and rescheduled. Overlapping commitments are rejected. |
| FR-06 | Study scheduling | The planner proposes blocks within availability and before deadlines. A student reviews blocks before saving. |
| FR-07 | Focus and habits | Focus sessions and habit check-ins persist and contribute to the relevant summaries. |
| FR-08 | Notes and goals | Students can link notes to courses or tasks, restore note versions and track goal progress. |
| FR-09 | Analytics | Charts reflect stored activity and show empty states when no data exists. |
| FR-10 | AI assistant | A configured provider returns validated structured suggestions. Missing keys and provider failures are reported. |
| FR-11 | Reminders | In-app reminders reflect upcoming work and respect notification preferences. |
| FR-12 | Data and security | A user can export their own data and change their password. Recovery uses expiring reset tokens and configured email delivery. |

### Quality requirements

- Usability. Navigation works across desktop, tablet and mobile layouts. Forms provide labels and keyboard access.
- Security. Passwords are hashed, sessions use protected cookies, SQL values are parameterized, and ownership is checked on linked records.
- Reliability. Database migrations are versioned, conflicting schedules are rejected and accepted schedule batches are transactional.
- Maintainability. UI utilities, scheduling logic, AI provider integration and persistence are separated.
- Performance. Browser libraries are served locally. SQLite uses foreign keys and write-ahead logging. High-concurrency deployments require a separate capacity assessment.

## 4. System design

### Components

```mermaid
flowchart LR
  B[Student browser] -->|Same-origin JSON| H[Python HTTP / WSGI]
  H --> A[Authentication and validation]
  A --> D[(SQLite)]
  H --> P[AI provider adapter]
  P --> E[Configured AI endpoint]
  H --> M[SMTP for password recovery]
```

The browser renders views and proposes study blocks. The server owns persistence and authorization. AI output is validated before it can be reviewed and saved. Provider credentials remain on the server.

### Data model

```mermaid
erDiagram
  USERS ||--|| PROFILES : has
  USERS ||--o{ SESSIONS : authenticates
  USERS ||--o{ SEMESTERS : owns
  SEMESTERS ||--o{ COURSES : groups
  COURSES ||--o{ TASKS : contains
  COURSES ||--o{ EVENTS : schedules
  COURSES ||--o{ NOTES : organizes
  TASKS ||--o{ FOCUS_SESSIONS : tracks
  TASKS ||--o{ TASK_ACTIVITY : records
  NOTES ||--o{ NOTE_HISTORY : versions
  HABITS ||--o{ HABIT_LOGS : records
  USERS ||--o{ HABITS : owns
  USERS ||--o{ GOALS : owns
  USERS ||--o{ NOTIFICATIONS : receives
  USERS ||--o{ AI_INTERACTIONS : records
```

Some relationships are optional, including a task's course and an event's linked task. User ownership is enforced in API queries as well as linked-record validation. Migrations live in `app/migrations`.

### Scheduling workflow

1. Read open tasks, deadlines, dependencies, availability and existing events.
2. Order work by deadline and priority, respecting dependency order.
3. Find available time, allow breaks and report work that cannot fit.
4. Present editable proposals for the student to accept or cancel.
5. Validate conflicts again on the server and save the accepted batch.

### Security boundaries

The server hashes passwords with scrypt and stores hashed session and reset tokens. Session cookies use HttpOnly and SameSite Strict. Set Secure cookies behind HTTPS. The server checks request origins when supplied, validates fields and limits authentication and AI requests in process. A public deployment needs a TLS proxy, centralized rate limiting and monitoring. AI requests send relevant workspace context only when requested. Notes, profile details and prior conversations are excluded from that context.

## 5. Implementation

- `app/server.py` implements routes, authorization, validation and database access.
- `app/ai_service.py` defines the provider interface and validates AI responses.
- `app/static/app.js` implements workspace views and interactions.
- `app/static/ui.js` contains shared UI helpers.
- `app/static/scheduler.mjs` contains the planning algorithm.
- `app/migrations/` defines the database schema and upgrades.
- `app/wsgi.py` exposes the application to a production WSGI server.

## 6. Verification and validation

API integration tests cover account access, user isolation, academic records, task dependencies, recurrence, bulk operations, calendar conflicts, notes, habits, focus tracking and reset flows. Scheduler tests cover availability, dependencies and existing blocks. AI and SMTP tests use mocks. Browser smoke tests cover registration, onboarding, scheduling, habits, themes, analytics and sign-in.

Run the commands in [Testing](TESTING.md). CI runs the automated checks on pushes and pull requests. A passing test suite does not verify live AI delivery, real email delivery, load capacity or production TLS.

## 7. Deployment and release

1. Review the change and run the automated checks.
2. Back up the database before applying migrations.
3. Configure environment variables in a private location.
4. Apply migrations once, then start the WSGI workers behind an HTTPS proxy.
5. Verify sign-in, a task workflow, calendar conflict handling and configured integrations.
6. Monitor errors and restore from a tested backup if a release cannot be recovered safely.

See [Deployment](DEPLOYMENT.md) for commands and operational limits.

## 8. Maintenance and change control

Use an issue for each defect or feature. Record the affected requirement, reproduction steps, expected behavior and acceptance criteria. Make changes on a short-lived branch, add tests, run CI and review the pull request before merging. Schema changes require a new migration and backup plan. Never commit credentials, private databases or user exports.

Prioritize security defects and data loss risks. Review dependencies and provider compatibility periodically. For a larger deployment, assess managed database storage, distributed rate limiting, background reminders and load testing.

## 9. Traceability and remaining risks

| Requirement | Main implementation | Verification |
| --- | --- | --- |
| FR-01, FR-02, FR-12 | Authentication and ownership checks in server.py | API authentication, ownership and reset tests |
| FR-03, FR-04 | Course and task APIs, task views | Academic and task integration tests |
| FR-05, FR-06 | Event validation, scheduler.mjs | Conflict, atomic schedule and scheduler tests |
| FR-07, FR-08, FR-09 | Focus, habit, note and activity records | Academic/notes/habits API tests and browser smoke tests |
| FR-10 | ai_service.py and assistant view | Mocked provider success, invalid response and failure tests |
| FR-11 | In-app reminder generation | Verify reminder preferences and refresh behavior during release checks |

Live AI and SMTP credentials have not been validated here. Reminder generation occurs on workspace refresh. SQLite and per-process rate limits constrain scaling. These limitations should be reviewed before public deployment.
