-- Our own photos of venues (taken by the Pint Route team), stored in R2 (binding PHOTOS).
-- Two sizes per photo, both JPEGs re-encoded in the browser, so no camera metadata (e.g. GPS).
CREATE TABLE IF NOT EXISTS venue_photos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  venue_id INTEGER NOT NULL REFERENCES venues (id) ON DELETE CASCADE,
  key_large TEXT NOT NULL,
  key_small TEXT NOT NULL,
  width INTEGER NOT NULL,
  height INTEGER NOT NULL,
  -- Lowest first; the first is the cover photo.
  position INTEGER NOT NULL DEFAULT 0,
  uploaded_by INTEGER REFERENCES users (id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_venue_photos_venue ON venue_photos (venue_id, position);
