-- Isolated Cloudflare D1 database for the dedicated Titan mailbox.
-- A keyed recipient tag prevents repeated requests across network locations.
CREATE TABLE IF NOT EXISTS reset_attempts (
  requested_at INTEGER NOT NULL,
  recipient TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS reset_window ON reset_attempts(requested_at);
CREATE INDEX IF NOT EXISTS reset_recipient ON reset_attempts(recipient,requested_at);
