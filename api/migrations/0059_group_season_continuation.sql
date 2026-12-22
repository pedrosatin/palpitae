ALTER TABLE groups ADD COLUMN predecessor_group_id TEXT REFERENCES groups(id);

CREATE UNIQUE INDEX IF NOT EXISTS idx_groups_predecessor_active
  ON groups(predecessor_group_id)
  WHERE predecessor_group_id IS NOT NULL AND deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS group_season_invites (
  id TEXT PRIMARY KEY,
  source_group_id TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  target_group_id TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status TEXT NOT NULL CHECK (status IN ('pending', 'accepted', 'ignored')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  decided_at TEXT
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_group_season_invites_pending
  ON group_season_invites(target_group_id, user_id)
  WHERE status = 'pending';

CREATE INDEX IF NOT EXISTS idx_group_season_invites_user_pending
  ON group_season_invites(user_id, created_at)
  WHERE status = 'pending';

CREATE INDEX IF NOT EXISTS idx_group_season_invites_target
  ON group_season_invites(target_group_id, status);

CREATE TABLE IF NOT EXISTS email_season_continuation_sends (
  competition_id TEXT NOT NULL REFERENCES competitions(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  first_attempt_at INTEGER NOT NULL,
  last_attempt_at INTEGER NOT NULL,
  sent_at INTEGER,
  PRIMARY KEY (competition_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_email_season_continuation_sends_user
  ON email_season_continuation_sends(user_id);
