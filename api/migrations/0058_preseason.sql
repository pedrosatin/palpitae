ALTER TABLE competitions ADD COLUMN preseason INTEGER NOT NULL DEFAULT 0;
ALTER TABLE competitions ADD COLUMN schedule_expected_on TEXT;
ALTER TABLE competitions ADD COLUMN schedule_released_at TEXT;
ALTER TABLE competitions ADD COLUMN schedule_notice_completed_at TEXT;

CREATE INDEX idx_competitions_preseason_released
  ON competitions(schedule_released_at) WHERE preseason = 1 AND schedule_notice_completed_at IS NULL;

CREATE TRIGGER preseason_schedule_inserted
AFTER INSERT ON matches
WHEN NEW.round = '1' AND NEW.postponed = 0
BEGIN
  UPDATE competitions SET schedule_released_at = datetime('now')
  WHERE id = NEW.competition_id AND preseason = 1 AND schedule_released_at IS NULL;
END;

CREATE TRIGGER preseason_schedule_updated
AFTER UPDATE OF round, postponed ON matches
WHEN NEW.round = '1' AND NEW.postponed = 0
BEGIN
  UPDATE competitions SET schedule_released_at = datetime('now')
  WHERE id = NEW.competition_id AND preseason = 1 AND schedule_released_at IS NULL;
END;

CREATE TABLE email_schedule_release_sends (
  competition_id TEXT NOT NULL REFERENCES competitions(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  first_attempt_at INTEGER NOT NULL,
  last_attempt_at INTEGER NOT NULL,
  sent_at INTEGER,
  PRIMARY KEY (competition_id, user_id)
);

CREATE INDEX idx_email_schedule_release_sends_user ON email_schedule_release_sends(user_id);
