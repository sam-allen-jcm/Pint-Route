-- A venue can be more than one type: `kind` is the main one (icon and label), `extra_kinds`
-- the others, stored as ",bar,nightclub," so filters can match with LIKE '%,bar,%'.
ALTER TABLE venues ADD COLUMN extra_kinds TEXT;

-- When a venue's name or town changes, its web address follows; old addresses redirect.
CREATE TABLE IF NOT EXISTS venue_slug_redirects (
  old_slug TEXT PRIMARY KEY,
  slug TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_venue_slug_redirects_slug ON venue_slug_redirects (slug);
