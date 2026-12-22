DROP INDEX IF EXISTS idx_predictions_group;
CREATE INDEX idx_predictions_group
  ON predictions(group_id, user_id, points_awarded, penalty_points, classified_points, multiplier);
