ALTER TABLE users ADD COLUMN is_admin INTEGER NOT NULL DEFAULT 0 CHECK(is_admin IN (0,1));
CREATE TABLE daily_visits (
 user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 day TEXT NOT NULL,
 PRIMARY KEY(user_id,day)
);
CREATE INDEX daily_visits_day ON daily_visits(day);
CREATE TABLE site_page_views (
 day TEXT PRIMARY KEY,
 views INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE achievement_awards (
 user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 badge_key TEXT NOT NULL,
 earned TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY(user_id,badge_key)
);
CREATE TABLE weekly_reports (
 user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 week_start TEXT NOT NULL,
 report TEXT NOT NULL,
 created TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY(user_id,week_start)
);
