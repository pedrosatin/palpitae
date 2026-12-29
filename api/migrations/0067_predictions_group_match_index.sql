CREATE INDEX IF NOT EXISTS idx_predictions_group_match
  ON predictions(group_id, match_id, user_id);
