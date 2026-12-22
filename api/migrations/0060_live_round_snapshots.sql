CREATE TABLE IF NOT EXISTS live_round_snapshots (
  group_id TEXT PRIMARY KEY REFERENCES groups(id) ON DELETE CASCADE,
  competition_id TEXT NOT NULL REFERENCES competitions(id),
  round TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  payload TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_live_round_snapshots_comp_round
  ON live_round_snapshots(competition_id, round);
