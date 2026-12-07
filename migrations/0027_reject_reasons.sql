-- Rejecting a venue ("not for Pint Route": members' clubs, restaurants, adult venues…). A rejected
-- venue has status 'hidden' (as admin-hidden venues always had), counts as checked, never goes
-- public, and FSA updates leave it alone. The reason is shown to admins only.
ALTER TABLE venues ADD COLUMN reject_reason TEXT;
