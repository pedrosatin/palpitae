CREATE INDEX idx_activation_users ON users(datetime(created_at));
CREATE INDEX idx_activation_groups ON groups(datetime(created_at)) WHERE deleted_at IS NULL;
CREATE INDEX idx_activation_members ON group_members(datetime(joined_at));
CREATE INDEX idx_activation_predictions ON predictions(group_id, user_id, datetime(created_at));
CREATE INDEX idx_activation_matches ON matches(competition_id, datetime(start_time), datetime(created_at)) WHERE postponed = 0;
