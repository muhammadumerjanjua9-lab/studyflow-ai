CREATE TABLE task_activity(id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE, status TEXT NOT NULL, changed TEXT NOT NULL);
CREATE INDEX task_activity_owner_date ON task_activity(user_id,changed);
INSERT INTO task_activity(user_id,task_id,status,changed) SELECT user_id,id,status,completed FROM tasks WHERE status='Done' AND completed!='';
CREATE TRIGGER task_activity_create AFTER INSERT ON tasks WHEN NEW.status='Done'
BEGIN
 INSERT INTO task_activity(user_id,task_id,status,changed) VALUES(NEW.user_id,NEW.id,NEW.status,COALESCE(NULLIF(NEW.completed,''),datetime('now','localtime')));
END;
CREATE TRIGGER task_activity_update AFTER UPDATE OF status ON tasks WHEN NEW.status!=OLD.status
BEGIN
 INSERT INTO task_activity(user_id,task_id,status,changed) VALUES(NEW.user_id,NEW.id,NEW.status,COALESCE(NULLIF(NEW.completed,''),datetime('now','localtime')));
END;
