-- Crawls made from our own pub directory.
--
-- A stop is now one of our venues (venue_id), a Google place (place_id), or both (a venue we've
-- linked to Google). place_id becomes optional, which SQLite can only do by rebuilding the table.
-- Stops that are only Google places are linked to our venue when that venue is published
-- (worked out when the crawl is read, so crawls switch over as towns are checked).
PRAGMA defer_foreign_keys = true;

CREATE TABLE stops_new (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  crawl_id    INTEGER NOT NULL REFERENCES crawls(id) ON DELETE CASCADE,
  place_id    TEXT,                                 -- Google Place ID, if known (only the ID is stored)
  venue_id    INTEGER,                              -- our venue (venues.id), when picked from the directory
  position    INTEGER NOT NULL,
  visited_on  TEXT,                                 -- YYYY-MM-DD, NULL = not visited
  note        TEXT,
  created_at  TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
INSERT INTO stops_new (id, crawl_id, place_id, position, visited_on, note, created_at)
  SELECT id, crawl_id, place_id, position, visited_on, note, created_at FROM stops;
DROP TABLE stops;
ALTER TABLE stops_new RENAME TO stops;
CREATE INDEX idx_stops_crawl_position ON stops (crawl_id, position);
CREATE INDEX idx_stops_place ON stops (place_id);
CREATE INDEX idx_stops_venue ON stops (venue_id);

-- Meeting point without Google: one of our venues, or a pin the crawl's editor dropped on the
-- map and named ("Station, main entrance"). meet_place_id stays for older Google meeting points.
ALTER TABLE crawls ADD COLUMN meet_venue_id INTEGER;
ALTER TABLE crawls ADD COLUMN meet_name TEXT;
ALTER TABLE crawls ADD COLUMN meet_lat REAL;
ALTER TABLE crawls ADD COLUMN meet_lng REAL;

-- Walking routes from openrouteservice (OpenStreetMap data), saved per pair of points so each
-- walk between two pubs is only asked for once. Keys are coordinates rounded to ~1 m, e.g.
-- "51.45612,-0.97103>51.45577,-0.96980". No user data. Refreshed after 90 days.
CREATE TABLE walk_legs (
  pair        TEXT    PRIMARY KEY,
  distance_m  INTEGER NOT NULL,
  duration_s  INTEGER NOT NULL,
  polyline    TEXT    NOT NULL,
  direct      INTEGER NOT NULL DEFAULT 0,
  fetched_at  TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX idx_walk_legs_fetched ON walk_legs (fetched_at);
