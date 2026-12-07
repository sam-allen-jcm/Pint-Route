-- "Most popular" on town pub lists counts the crawls each pub is on, by Google Place ID.
CREATE INDEX IF NOT EXISTS idx_stops_place ON stops (place_id);
