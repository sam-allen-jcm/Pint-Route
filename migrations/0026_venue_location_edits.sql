-- Admins can place or move a venue's map marker (Admin → Pubs → a pub → Map position). Like other
-- edited fields, an admin's position ("location" in edited_fields) is never overwritten by FSA
-- updates. The FSA's own position is kept here for "Use FSA's".
ALTER TABLE venues ADD COLUMN fsa_lat REAL;
ALTER TABLE venues ADD COLUMN fsa_lng REAL;
-- Nobody has edited a position yet, so today's positions are the FSA's.
UPDATE venues SET fsa_lat = lat, fsa_lng = lng WHERE fsa_id IS NOT NULL;
