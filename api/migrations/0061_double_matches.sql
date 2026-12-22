CREATE TABLE IF NOT EXISTS double_matches (
  group_id TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  round TEXT NOT NULL,
  match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (group_id, user_id, round)
);

CREATE INDEX IF NOT EXISTS idx_double_matches_match ON double_matches(match_id);

ALTER TABLE predictions ADD COLUMN multiplier INTEGER NOT NULL DEFAULT 1 CHECK (multiplier IN (1, 2));
