ALTER TABLE competitions ADD COLUMN testing_notice INTEGER NOT NULL DEFAULT 0 CHECK (testing_notice IN (0, 1));
