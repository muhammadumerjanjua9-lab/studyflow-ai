# Deployment

## Production process

Use a Linux host with Python 3.11+, a persistent private directory and an HTTPS reverse proxy. From the app directory

```sh
python3 -m venv .venv
. .venv/bin/activate
python3 -m pip install -r requirements.txt
cp .env.example .env
# Edit .env with the deployment values before starting.
python3 migrate.py
gunicorn --bind 127.0.0.1:8000 --workers 2 --threads 4 wsgi:application
```

Set `COOKIE_SECURE=1`, a private absolute `STUDYFLOW_DB` path, and the HTTPS `PUBLIC_URL`. Configure SMTP and the AI provider only if those features are needed. Restrict filesystem access to the service account. Terminate TLS at the reverse proxy and preserve the original Host header. Do not expose the SQLite file or environment file.

Configure the proxy with request-size and rate limits, especially for registration, Google sign-in, password recovery and AI requests. In-process rate limits are per worker and reset on restart. Restrict access to the application port to the proxy. Set up process supervision, health monitoring and log retention.

## Backups and upgrades

Use SQLite's online backup API to capture a consistent snapshot while the service is running

```sh
python3 - <<'PY'
import sqlite3
source = sqlite3.connect('/path/to/studyflow.sqlite3')
backup = sqlite3.connect('/private/backups/studyflow-backup.sqlite3')
with backup:
    source.backup(backup)
backup.close()
source.close()
PY
```

Backups contain private student data. Encrypt and restrict them, and test restoration. Before upgrading, take a backup, stop workers, run `python3 migrate.py`, then restart the service. Run migrations once before starting multiple workers.

## Deployment limits

The included server is suitable for a small single-instance installation. There is no external email queue, push notification service or distributed rate limiter. In-app reminders are generated on workspace refresh. For larger deployments, add a shared job queue, centralized rate limiting and a managed database. Review security and privacy requirements before handling real student records.
