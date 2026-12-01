-- Public verification cooldown (SIP-007): one verification per client every N seconds.
-- key = HMAC-SHA256 of the client IP (the raw IP is not stored).
CREATE TABLE verify_cooldown (
  key   TEXT    PRIMARY KEY,
  until INTEGER NOT NULL
);
CREATE INDEX idx_verify_cooldown_until ON verify_cooldown (until);
