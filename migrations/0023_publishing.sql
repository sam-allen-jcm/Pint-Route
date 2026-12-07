-- A venue is public only once an admin has published it. The FSA import and Google check just
-- prepare a suggestion (verified = Google's view). Everything starts unpublished ("hide until checked").
ALTER TABLE venues ADD COLUMN published_at TEXT;
ALTER TABLE venues ADD COLUMN published_by INTEGER;
-- When the FSA's own details (name, address, town, postcode) last changed, or the venue closed:
-- "Changed since you checked" lists venues where this is later than checked_at.
ALTER TABLE venues ADD COLUMN fsa_changed_at TEXT;
CREATE INDEX IF NOT EXISTS idx_venues_published ON venues (published_at, status);

-- Pubs an admin had already ticked as checked (before publishing existed) while they were listed:
-- that tick meant "this is right", so they stay public.
UPDATE venues SET published_at = checked_at, published_by = checked_by
WHERE checked_at IS NOT NULL AND status = 'active' AND verified = 1 AND kind NOT IN ('club', 'other');
