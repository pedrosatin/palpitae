CREATE TABLE IF NOT EXISTS email_pause_return_sends (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  return_week TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (user_id, return_week)
);
