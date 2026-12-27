ALTER TABLE predictions ADD COLUMN revision INTEGER NOT NULL DEFAULT 1;
ALTER TABLE predictions ADD COLUMN needs_review INTEGER NOT NULL DEFAULT 0;

CREATE TRIGGER prediction_revision_legacy
AFTER UPDATE OF predicted_home_score, predicted_away_score, predicted_penalty_winner ON predictions
WHEN OLD.revision = NEW.revision
BEGIN
  UPDATE predictions SET revision = revision + 1 WHERE id = NEW.id;
END;

CREATE TRIGGER matches_review_predictions
AFTER UPDATE OF home_team_id, away_team_id ON matches
WHEN (OLD.home_team_id IS NOT NEW.home_team_id OR OLD.away_team_id IS NOT NEW.away_team_id)
 AND NOT (OLD.home_team_id IS NEW.away_team_id AND OLD.away_team_id IS NEW.home_team_id)
BEGIN
  UPDATE predictions SET needs_review = 1, revision = revision + 1 WHERE match_id = NEW.id;
END;
