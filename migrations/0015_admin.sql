-- The admin control dashboard.

-- Roles live in the database ("admin"); the ADMIN_EMAILS secret still works as a fallback so
-- the owner can't be locked out. Suspended accounts can't log in.
ALTER TABLE users ADD COLUMN role TEXT;
ALTER TABLE users ADD COLUMN suspended_at TEXT;

-- Two-step login (authenticator app codes). The secret is only used to check codes; recovery
-- codes are stored as SHA-256 hashes (JSON array) and each works once.
ALTER TABLE users ADD COLUMN totp_secret TEXT;
ALTER TABLE users ADD COLUMN totp_pending TEXT;
ALTER TABLE users ADD COLUMN totp_enabled_at TEXT;
ALTER TABLE users ADD COLUMN recovery_codes TEXT;

-- A password was right but a two-step code is still needed. Only the SHA-256 of the token is stored.
CREATE TABLE login_challenges (
  id          TEXT    PRIMARY KEY,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at  TEXT    NOT NULL
);

-- Every admin action, for accountability.
CREATE TABLE admin_audit (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  admin_id     INTEGER,                 -- kept if the admin's account is later deleted (SET NULL)
  admin_name   TEXT    NOT NULL,        -- username at the time
  action       TEXT    NOT NULL,        -- e.g. venue.edit, user.suspend, report.resolve
  target_type  TEXT,
  target_id    TEXT,
  detail       TEXT,                    -- short JSON summary of the change
  created_at   TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX idx_admin_audit_created ON admin_audit (created_at);

-- Reports from the Report button on crawls (replaces emailing us).
CREATE TABLE reports (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  crawl_id      INTEGER REFERENCES crawls(id) ON DELETE SET NULL,
  crawl_slug    TEXT    NOT NULL,
  crawl_name    TEXT    NOT NULL,       -- as it was when reported
  reason        TEXT    NOT NULL,       -- spam | offensive | personal_info | wrong_info | other
  details       TEXT,                   -- optional, up to 500 characters
  reporter_id   INTEGER REFERENCES users(id) ON DELETE SET NULL,
  status        TEXT    NOT NULL DEFAULT 'open',  -- open | resolved
  outcome       TEXT,                   -- dismissed | unpublished | deleted
  resolved_by   INTEGER,
  resolved_at   TEXT,
  created_at    TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX idx_reports_status ON reports (status, created_at);
