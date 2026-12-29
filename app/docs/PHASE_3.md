# Phase 3 · StudyFlow AI 1.3.0

## Features

### Installable web app

Open StudyFlow over HTTPS (or localhost), then use Settings → Install app. Supported browsers may show their own install prompt. On iPhone and iPad, use Safari → Share → Add to Home Screen.

The service worker caches public application assets and provides an offline message. Sign-in, private workspace data and edits require a connection. API responses and OAuth routes are never cached by the service worker. Installation depends on browser support and an initial successful online visit.

### Weekly report

Open Weekly report from the sidebar. The report covers the current Monday–Sunday week using the profile timezone. It counts focus sessions and minutes, distinct completed tasks, and habit check-in records. The AI reflection is optional and generated only when requested. Only the week start and aggregate counts are sent to the configured AI provider. A generated reflection is saved for that week and may become stale as activity changes. Provider usage may incur charges.

Set AI_API_KEY and optionally AI_MODEL and AI_BASE_URL on the server to enable reflections. Without a key, the activity totals still work.

### Achievements

Open Achievements to see progress toward seven badges. Badges cover focus sessions, focus minutes, completed tasks, habit check-ins, consecutive focus days and completed goals. An earned badge remains awarded if the underlying records are later removed. Awards are calculated when workspace state is refreshed.

### Admin dashboard

The dashboard is available only to users granted administrator access from the trusted host console. First confirm the intended person's account identity through a trusted channel, especially for accounts created with email and password. Then, from the app directory with the same database configuration as the web app, run

```sh
python3 manage_admin.py --email your-account@example.com --grant
```

To revoke access

```sh
python3 manage_admin.py --email your-account@example.com --revoke
```

Refresh the workspace after granting access. The dashboard shows total accounts, registrations today, page views, task and focus session totals, and seven days of signed-in active accounts and page views, and database availability. Activity is counted once per account per UTC day when workspace state is loaded. Page views count requests for the home page, including anonymous requests and bots. They are not unique visitors. No IP addresses are stored for these counters. No individual student records are displayed.

## Upgrade

Back up the SQLite database before deploying. Pull the release and run migrations with the same environment and database path used by the web app, then reload the WSGI application. Migration 007 adds admin roles, daily activity, badge awards and weekly reflections. Existing accounts start without admin privileges. No OAuth credentials need to change.

## Verification

The automated tests cover role enforcement, user isolation, badge persistence, weekly report generation with a mocked provider and public PWA assets. Actual installation and live AI generation depend on browser and provider configuration.
