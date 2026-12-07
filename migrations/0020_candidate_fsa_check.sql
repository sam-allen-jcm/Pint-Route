-- When a Google find was last looked up in the FSA's other categories (restaurants, hotels…) and
-- nothing matched, so it isn't looked up again on every run.
ALTER TABLE google_candidates ADD COLUMN fsa_checked_at TEXT;
