# Changelog

## 1.6.0

- Add a locally trained intent classifier and workspace-grounded assistant.
- Include reproducible training data, model artifact, evaluation and integration tests.
- Keep hosted AI available through explicit selection.

## 1.5.0

- Add reusable workflow presets, saved workflow history and progress tracking.
- Add reviewed adaptive scheduling for unfinished tasks, with conflict checks and retry protection.
- Add migration 009, account-isolation and rollback tests, and the five-phase guide.

## 1.4.0

- Add Workflow AI foundation and a reviewable study planner for exams, assignments and general goals.
- Support optional AI task suggestions with a template fallback and conflict-aware calendar blocks.
- Save reviewed plans atomically with retry protection; add migration 008 and tests.

## 1.3.0

- Add installable PWA with an offline fallback for public assets.
- Add a host-provisioned admin dashboard with aggregate activity and database status.
- Add weekly study reports with optional AI reflections and seven persistent achievement badges.
- Add migration 007, Phase 3 documentation and automated tests.

## 1.0.2

- Redirect successful Google sign-in and account linking into the workspace.
- Refresh the session when linking Google and use a cross-site-compatible session cookie.
- Show persistent guidance when Google sign-in fails and log safe failure details.

## 1.0.1

- Remove the demo entry point and require a personal account to open a workspace.
- Show Google sign-in on login and registration, with a setup notice when unconfigured.
- Disable access through legacy demo sessions without deleting stored records.

## 1.0.0

First numbered release of StudyFlow AI.

### Added

- Google account creation, sign-in and linking for existing accounts.
- Password visibility controls for sign-in, registration and password changes.
- Priority shortlist on the dashboard.
- Weekly focus consistency chart and consecutive study-day count.
- Google OAuth setup documentation and automated authentication tests.

### Included

- Student workspaces for tasks, courses, calendars, notes, habits and focus sessions.
- Study planning, analytics and optional AI assistant integration.

Google sign-in requires OAuth credentials configured on the server.
