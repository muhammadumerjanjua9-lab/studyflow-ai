CREATE TABLE workflow_runs (
 id INTEGER PRIMARY KEY,
 user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 goal TEXT NOT NULL,
 kind TEXT NOT NULL,
 deadline TEXT NOT NULL,
 daily_minutes INTEGER NOT NULL,
 course_id INTEGER REFERENCES courses(id) ON DELETE SET NULL,
 source TEXT NOT NULL DEFAULT 'template',
 archived INTEGER NOT NULL DEFAULT 0,
 created TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX workflow_runs_owner ON workflow_runs(user_id,id);
CREATE TABLE workflow_run_tasks (
 run_id INTEGER NOT NULL REFERENCES workflow_runs(id) ON DELETE CASCADE,
 ordinal INTEGER NOT NULL,
 task_id INTEGER REFERENCES tasks(id) ON DELETE SET NULL,
 PRIMARY KEY(run_id,ordinal)
);
CREATE TABLE workflow_run_blocks (
 run_id INTEGER NOT NULL REFERENCES workflow_runs(id) ON DELETE CASCADE,
 event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
 PRIMARY KEY(run_id,event_id)
);
CREATE TABLE workflow_run_updates (
 id INTEGER PRIMARY KEY,
 run_id INTEGER NOT NULL REFERENCES workflow_runs(id) ON DELETE CASCADE,
 action TEXT NOT NULL CHECK(action IN ('created','replanned','archived','restored')),
 deadline TEXT NOT NULL,
 blocks_added INTEGER NOT NULL DEFAULT 0,
 created TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
