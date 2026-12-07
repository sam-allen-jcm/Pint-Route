-- "Closed or changed?" reports from pub pages.
CREATE TABLE IF NOT EXISTS venue_reports (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  venue_id     INTEGER REFERENCES venues (id) ON DELETE SET NULL,
  venue_slug   TEXT    NOT NULL,
  venue_name   TEXT    NOT NULL,          -- as it was when reported
  reason       TEXT    NOT NULL,          -- closed | renamed | wrong_details | not_a_pub | other
  details      TEXT,                      -- optional, up to 500 characters
  reporter_id  INTEGER REFERENCES users (id) ON DELETE SET NULL,
  status       TEXT    NOT NULL DEFAULT 'open',  -- open | resolved
  outcome      TEXT,                      -- dismissed | fixed | closed
  resolved_by  INTEGER,
  resolved_at  TEXT,
  created_at   TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_venue_reports_status ON venue_reports (status, created_at);

-- Possible renames or takeovers, found after an import: a venue that closed, and a new FSA record
-- at the same postcode or within ~40 m. An admin merges them (keeping the old record's address,
-- photos and history) or dismisses the pair.
CREATE TABLE IF NOT EXISTS venue_merge_candidates (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  old_id      INTEGER NOT NULL REFERENCES venues (id) ON DELETE CASCADE,
  new_id      INTEGER NOT NULL REFERENCES venues (id) ON DELETE CASCADE,
  distance_m  INTEGER,
  status      TEXT    NOT NULL DEFAULT 'open',  -- open | merged | dismissed
  found_at    TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (old_id, new_id)
);
CREATE INDEX IF NOT EXISTS idx_venue_merge_status ON venue_merge_candidates (status);
