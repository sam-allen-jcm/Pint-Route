-- Names a venue has had before (shown as "Previously known as…" and searchable).
CREATE TABLE IF NOT EXISTS venue_names (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  venue_id    INTEGER NOT NULL REFERENCES venues (id) ON DELETE CASCADE,
  name        TEXT    NOT NULL,
  source      TEXT    NOT NULL DEFAULT 'admin',  -- admin | rename | merge
  created_at  TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (venue_id, name)
);
CREATE INDEX IF NOT EXISTS idx_venue_names_name ON venue_names (name COLLATE NOCASE);

-- Who runs a venue: a pub company, a brewery, or independent. Admins pick from this list (and can add to it).
CREATE TABLE IF NOT EXISTS operators (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  name        TEXT    NOT NULL UNIQUE COLLATE NOCASE,
  slug        TEXT    NOT NULL UNIQUE,
  kind        TEXT    NOT NULL,                  -- pub_company | brewery | independent
  created_at  TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
ALTER TABLE venues ADD COLUMN operator_id INTEGER REFERENCES operators (id) ON DELETE SET NULL;

INSERT OR IGNORE INTO operators (name, slug, kind) VALUES
  ('Independent (free house)', 'independent', 'independent'),
  ('Wetherspoon', 'wetherspoon', 'pub_company'),
  ('Stonegate', 'stonegate', 'pub_company'),
  ('Greene King', 'greene-king', 'brewery'),
  ('Mitchells & Butlers', 'mitchells-butlers', 'pub_company'),
  ('Marston''s', 'marstons', 'pub_company'),
  ('Fuller''s', 'fullers', 'pub_company'),
  ('Young''s', 'youngs', 'pub_company'),
  ('Admiral Taverns', 'admiral-taverns', 'pub_company'),
  ('Punch Pubs', 'punch-pubs', 'pub_company'),
  ('Star Pubs (Heineken)', 'star-pubs', 'brewery'),
  ('Brakspear', 'brakspear', 'pub_company'),
  ('Loungers', 'loungers', 'pub_company'),
  ('Amber Taverns', 'amber-taverns', 'pub_company'),
  ('Samuel Smith''s', 'samuel-smiths', 'brewery'),
  ('Shepherd Neame', 'shepherd-neame', 'brewery'),
  ('St Austell', 'st-austell', 'brewery'),
  ('Hall & Woodhouse', 'hall-woodhouse', 'brewery'),
  ('Wadworth', 'wadworth', 'brewery'),
  ('Arkell''s', 'arkells', 'brewery'),
  ('BrewDog', 'brewdog', 'brewery');
