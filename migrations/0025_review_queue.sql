-- "To review" (Admin): changes from the FSA to pubs an admin has checked or published wait for a
-- decision instead of being applied automatically.
--
-- fsa_reviewed: the FSA's details (JSON: name, address, town, locality, postcode) as they were when an
-- admin last looked at the pub (checked it, edited it, or accepted/kept a change). A field is waiting
-- for review when the FSA's value has changed since then and differs from ours.
ALTER TABLE venues ADD COLUMN fsa_reviewed TEXT;
-- A checked or published pub the FSA no longer lists: waits for "Mark closed" or "Keep open" instead
-- of being closed automatically. 'kept' = an admin chose "Keep open" (cleared when the FSA lists it again).
ALTER TABLE venues ADD COLUMN fsa_gone_at TEXT;

UPDATE venues
SET fsa_reviewed = json_object('name', fsa_name, 'address', fsa_address, 'town', fsa_town,
                               'locality', fsa_locality, 'postcode', fsa_postcode)
WHERE fsa_name IS NOT NULL AND (checked_at IS NOT NULL OR published_at IS NOT NULL);
