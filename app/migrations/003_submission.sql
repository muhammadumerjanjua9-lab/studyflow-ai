ALTER TABLE tasks ADD COLUMN submission TEXT NOT NULL DEFAULT 'Not submitted' CHECK(submission IN ('Not submitted','Submitted','Returned'));
