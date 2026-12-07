-- Per-field edits: which fields an admin has changed (",name,town,"). Only those are kept when the
-- FSA data is re-imported; the rest keep updating. Fields: name, kind (incl. extra types), address,
-- town, locality, postcode, status (listed/hidden/closed decided by an admin).
ALTER TABLE venues ADD COLUMN edited_fields TEXT;
-- What the FSA itself has, refreshed on every import, so the editor can show it next to an edit.
ALTER TABLE venues ADD COLUMN fsa_name TEXT;
ALTER TABLE venues ADD COLUMN fsa_address TEXT;
ALTER TABLE venues ADD COLUMN fsa_town TEXT;
ALTER TABLE venues ADD COLUMN fsa_locality TEXT;
ALTER TABLE venues ADD COLUMN fsa_postcode TEXT;
-- "Checked" by an admin going through a town.
ALTER TABLE venues ADD COLUMN checked_at TEXT;
ALTER TABLE venues ADD COLUMN checked_by INTEGER;

-- Venues locked as a whole by earlier edits: we don't know which fields were changed, so all of them.
UPDATE venues SET edited_fields = ',name,kind,address,town,locality,postcode,status,' WHERE admin_locked = 1;
-- Unedited FSA venues: today's values are the FSA's.
UPDATE venues SET fsa_name = name, fsa_address = address, fsa_town = town, fsa_locality = locality, fsa_postcode = postcode
WHERE admin_locked = 0 AND source IN ('fsa', 'fsa_match');
