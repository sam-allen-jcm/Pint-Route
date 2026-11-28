-- Better places for the pub directory: the postal town (already in `town`), the village or
-- district within it, and the region (from the Food Standards Agency's council list).
-- `admin_locked` keeps an admin's corrections (name, kind, hidden) through re-imports.
ALTER TABLE venues ADD COLUMN locality TEXT;
ALTER TABLE venues ADD COLUMN region TEXT;
ALTER TABLE venues ADD COLUMN admin_locked INTEGER NOT NULL DEFAULT 0;
ALTER TABLE fsa_imports ADD COLUMN region TEXT;
CREATE INDEX idx_venues_region ON venues (region, status);
