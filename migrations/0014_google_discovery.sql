-- Google decides what's a pub. For each council area, admins run a Google Places search over
-- the area; every pub, bar, taproom or nightclub Google finds is matched to its Food Standards
-- Agency record (which gives us a name, address and hygiene rating we're allowed to store).
--
-- venues.verified: NULL = area not checked with Google yet (our own guess decides),
--                  1 = Google lists it as a drinking place, 0 = checked, not one (hidden).
ALTER TABLE venues ADD COLUMN verified INTEGER;
ALTER TABLE fsa_imports ADD COLUMN discovered_at TEXT;

-- Drinking places Google found that have no FSA record yet, for an admin to add by hand.
-- Google's terms allow storing Place IDs; coordinates only for up to 30 days, so rows are
-- refreshed by each search and older ones deleted.
CREATE TABLE google_candidates (
  place_id      TEXT    PRIMARY KEY,
  authority_id  INTEGER NOT NULL,
  lat           REAL,
  lng           REAL,
  kind          TEXT    NOT NULL,
  found_at      TEXT    NOT NULL,
  dismissed     INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX idx_google_candidates_authority ON google_candidates (authority_id, dismissed);

-- When Google last confirmed the venue (so a search can tell what it didn't find).
ALTER TABLE venues ADD COLUMN verified_at TEXT;
