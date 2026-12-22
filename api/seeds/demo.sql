INSERT INTO users (id, email, provider, provider_id) VALUES
  ('demo-ana',  'ana@example.test',  'google', 'demo-ana'),
  ('demo-bia',  'bia@example.test',  'google', 'demo-bia'),
  ('demo-caio', 'caio@example.test', 'google', 'demo-caio')
ON CONFLICT DO NOTHING;

INSERT INTO profiles (user_id, nickname) VALUES
  ('demo-ana', 'Ana Demo'),
  ('demo-bia', 'Bia Demo'),
  ('demo-caio', 'Caio Demo')
ON CONFLICT DO NOTHING;

INSERT INTO competitions (id, name, slug, external_id, provider, season, status, type, penalty_phases, visibility) VALUES
  ('demo-comp', 'Liga Demo (homologação)', 'demo-liga-2027', 'demo-liga-2027', 'football-data', '2027', 'ongoing', 'league', '[]', 'public')
ON CONFLICT DO NOTHING;

INSERT INTO teams (id, name, slug, short_name) VALUES
  ('demo-fogo', 'Fogo FC', 'fogo-fc', 'FOG'),
  ('demo-agua', 'Água EC', 'agua-ec', 'AGU'),
  ('demo-terra', 'Terra AC', 'terra-ac', 'TER'),
  ('demo-ar', 'Aranha FC', 'aranha-fc', 'ARA'),
  ('demo-sol', 'Sol FC', 'sol-fc', 'SOL'),
  ('demo-lua', 'Lua EC', 'lua-ec', 'LUA')
ON CONFLICT (id) DO UPDATE SET short_name = excluded.short_name;

INSERT INTO matches (id, competition_id, external_id, provider, home_team_id, away_team_id, start_time, status, round, home_score, away_score, scored_at, postponed) VALUES
  ('demo-m1', 'demo-comp', 'demo-m1', 'football-data', 'demo-fogo',  'demo-agua',  strftime('%Y-%m-%dT%H:00:00Z', 'now', '-40 days'), 'finished',  '1', 2, 1, strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-40 days', '+2 hours'), 0),
  ('demo-m2', 'demo-comp', 'demo-m2', 'football-data', 'demo-terra', 'demo-ar',    strftime('%Y-%m-%dT%H:00:00Z', 'now', '-39 days'), 'finished',  '1', 0, 0, strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-39 days', '+2 hours'), 0),
  ('demo-m3', 'demo-comp', 'demo-m3', 'football-data', 'demo-sol',   'demo-lua',   strftime('%Y-%m-%dT%H:00:00Z', 'now', '-12 days'), 'finished',  '2', 3, 1, strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-12 days', '+2 hours'), 0),
  ('demo-m4', 'demo-comp', 'demo-m4', 'football-data', 'demo-agua',  'demo-fogo',  strftime('%Y-%m-%dT%H:00:00Z', 'now', '-11 days'), 'finished',  '2', 1, 1, strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-11 days', '+2 hours'), 0),
  ('demo-m5', 'demo-comp', 'demo-m5', 'football-data', 'demo-fogo',  'demo-sol',   strftime('%Y-%m-%dT%H:%M:00Z', 'now', '-30 minutes'), 'live',   '3', 1, 0, NULL, 0),
  ('demo-m6', 'demo-comp', 'demo-m6', 'football-data', 'demo-lua',   'demo-terra', strftime('%Y-%m-%dT%H:00:00Z', 'now', '+2 days'),  'scheduled', '3', NULL, NULL, NULL, 0),
  ('demo-m7', 'demo-comp', 'demo-m7', 'football-data', 'demo-ar',    'demo-agua',  strftime('%Y-%m-%dT%H:00:00Z', 'now', '+3 days'),  'scheduled', '3', NULL, NULL, NULL, 0)
ON CONFLICT (id) DO UPDATE SET
  start_time = excluded.start_time,
  status = excluded.status,
  home_score = excluded.home_score,
  away_score = excluded.away_score,
  scored_at = excluded.scored_at,
  postponed = 0;

INSERT INTO groups (id, name, competition_id, owner_user_id, invite_code, points_exact, points_winner, points_penalty, points_classified, predictions_visibility) VALUES
  ('00000000-0000-4000-8000-0000000000d3', 'Bolão Demo da Galera', 'demo-comp', 'demo-ana', 'DDDD-2222', 3, 1, 1, 0, 'hidden')
ON CONFLICT (id) DO UPDATE SET invite_code = excluded.invite_code, deleted_at = NULL;

INSERT INTO group_members (id, group_id, user_id, role, joined_at) VALUES
  ('demo-gm-ana',  '00000000-0000-4000-8000-0000000000d3', 'demo-ana',  'owner',  strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-45 days')),
  ('demo-gm-bia',  '00000000-0000-4000-8000-0000000000d3', 'demo-bia',  'member', strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-44 days')),
  ('demo-gm-caio', '00000000-0000-4000-8000-0000000000d3', 'demo-caio', 'member', strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-43 days'))
ON CONFLICT DO NOTHING;

DELETE FROM live_round_snapshots WHERE group_id = '00000000-0000-4000-8000-0000000000d3';
DELETE FROM double_matches WHERE group_id = '00000000-0000-4000-8000-0000000000d3';
DELETE FROM predictions WHERE group_id = '00000000-0000-4000-8000-0000000000d3';

INSERT INTO predictions (id, user_id, group_id, match_id, predicted_home_score, predicted_away_score, points_awarded, penalty_points, classified_points, multiplier) VALUES
  ('demo-p-ana-m1',  'demo-ana',  '00000000-0000-4000-8000-0000000000d3', 'demo-m1', 2, 1, 3, 0, 0, 2),
  ('demo-p-ana-m2',  'demo-ana',  '00000000-0000-4000-8000-0000000000d3', 'demo-m2', 1, 1, 1, 0, 0, 1),
  ('demo-p-ana-m3',  'demo-ana',  '00000000-0000-4000-8000-0000000000d3', 'demo-m3', 3, 1, 3, 0, 0, 1),
  ('demo-p-ana-m5',  'demo-ana',  '00000000-0000-4000-8000-0000000000d3', 'demo-m5', 2, 0, 0, 0, 0, 1),
  ('demo-p-bia-m1',  'demo-bia',  '00000000-0000-4000-8000-0000000000d3', 'demo-m1', 0, 0, 0, 0, 0, 1),
  ('demo-p-bia-m2',  'demo-bia',  '00000000-0000-4000-8000-0000000000d3', 'demo-m2', 0, 0, 3, 0, 0, 1),
  ('demo-p-bia-m3',  'demo-bia',  '00000000-0000-4000-8000-0000000000d3', 'demo-m3', 1, 1, 0, 0, 0, 1),
  ('demo-p-bia-m5',  'demo-bia',  '00000000-0000-4000-8000-0000000000d3', 'demo-m5', 1, 0, 0, 0, 0, 1),
  ('demo-p-caio-m1', 'demo-caio', '00000000-0000-4000-8000-0000000000d3', 'demo-m1', 1, 1, 0, 0, 0, 1),
  ('demo-p-caio-m2', 'demo-caio', '00000000-0000-4000-8000-0000000000d3', 'demo-m2', 0, 0, 3, 0, 0, 1),
  ('demo-p-caio-m4', 'demo-caio', '00000000-0000-4000-8000-0000000000d3', 'demo-m4', 1, 1, 3, 0, 0, 1),
  ('demo-p-caio-m6', 'demo-caio', '00000000-0000-4000-8000-0000000000d3', 'demo-m6', 1, 0, 0, 0, 0, 1);

INSERT INTO double_matches (group_id, user_id, round, match_id, updated_at) VALUES
  ('00000000-0000-4000-8000-0000000000d3', 'demo-ana', '1', 'demo-m1', strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-41 days'));

UPDATE leaderboard SET total_points = 0, exact_hits = 0
  WHERE group_id = '00000000-0000-4000-8000-0000000000d3';
INSERT INTO leaderboard (group_id, user_id, total_points, exact_hits) VALUES
  ('00000000-0000-4000-8000-0000000000d3', 'demo-ana',  10, 2),
  ('00000000-0000-4000-8000-0000000000d3', 'demo-bia',  3, 1),
  ('00000000-0000-4000-8000-0000000000d3', 'demo-caio', 6, 2)
ON CONFLICT (group_id, user_id) DO UPDATE SET
  total_points = excluded.total_points,
  exact_hits = excluded.exact_hits;
