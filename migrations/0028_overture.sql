-- Overture Maps Places (free, storable open data) as a second source of pubs and bars, for the
-- ones the Food Standards Agency doesn't list (pubs that don't serve food, bars registered under the
-- kitchen operator's name…). See src/worker/overture.ts.

-- The Overture place a venue is linked to (its GERS id, stable between releases).
ALTER TABLE venues ADD COLUMN overture_id TEXT;
CREATE INDEX idx_venues_overture ON venues (overture_id);

-- When an area last had its Overture pass, and from which release.
ALTER TABLE fsa_imports ADD COLUMN overture_at TEXT;
ALTER TABLE fsa_imports ADD COLUMN overture_release TEXT;

-- Overture finds in an area that matched none of our venues, waiting to be looked up in the FSA's
-- other categories and then added (from the FSA's data if found, otherwise from Overture's).
-- Short-lived: rows are deleted as they are handled.
CREATE TABLE overture_finds (
  id            TEXT    PRIMARY KEY,
  authority_id  INTEGER NOT NULL,
  name          TEXT    NOT NULL,
  kind          TEXT    NOT NULL,
  lat           REAL    NOT NULL,
  lng           REAL    NOT NULL,
  address       TEXT,
  locality      TEXT,
  postcode      TEXT,
  confidence    REAL,
  found_at      TEXT    NOT NULL
);
CREATE INDEX idx_overture_finds_authority ON overture_finds (authority_id);
