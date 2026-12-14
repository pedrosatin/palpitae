-- Cobre a recomposição do ranking por grupo sem TEMP B-TREE na temporada.
DROP INDEX IF EXISTS idx_predictions_group;
CREATE INDEX IF NOT EXISTS idx_predictions_group
  ON predictions(group_id, user_id, points_awarded, penalty_points, classified_points);
