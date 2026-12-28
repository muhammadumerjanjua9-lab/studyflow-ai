ALTER TABLE events ADD COLUMN task_id INTEGER REFERENCES tasks(id) ON DELETE SET NULL;
CREATE TRIGGER focus_add AFTER INSERT ON focus_sessions WHEN NEW.task_id IS NOT NULL
BEGIN
 UPDATE tasks SET actual=actual+CAST(ROUND(NEW.minutes) AS INTEGER) WHERE id=NEW.task_id AND user_id=NEW.user_id;
END;
CREATE TRIGGER focus_remove AFTER DELETE ON focus_sessions WHEN OLD.task_id IS NOT NULL
BEGIN
 UPDATE tasks SET actual=MAX(0,actual-CAST(ROUND(OLD.minutes) AS INTEGER)) WHERE id=OLD.task_id AND user_id=OLD.user_id;
END;
CREATE TRIGGER focus_change AFTER UPDATE OF minutes,task_id ON focus_sessions
BEGIN
 UPDATE tasks SET actual=MAX(0,actual-CAST(ROUND(OLD.minutes) AS INTEGER)) WHERE id=OLD.task_id AND user_id=OLD.user_id;
 UPDATE tasks SET actual=actual+CAST(ROUND(NEW.minutes) AS INTEGER) WHERE id=NEW.task_id AND user_id=NEW.user_id;
END;
