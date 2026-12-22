ALTER TABLE groups ADD COLUMN double_match_enabled INTEGER NOT NULL DEFAULT 1 CHECK (double_match_enabled IN (0, 1));
