-- BlockCert initial schema (Cloudflare D1 / SQLite).
-- Design rules:
--   * No document content or file name is ever stored: only the SHA-256 hash.
--   * Chains are identified by CAIP-2 ids (e.g. "eip155:11155111"), so the
--     same schema works for any EVM chain and, later, non-EVM namespaces.
--   * Timestamps are unix seconds (INTEGER).

PRAGMA foreign_keys = ON;

-- Accounts are wallet-based (Sign-In with Ethereum): no email, no password.
-- Admins are configured by address (ADMIN_ADDRESSES), not stored here.
CREATE TABLE user (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  status     TEXT    NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'disabled')),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

-- Server-side sessions. Only the SHA-256 of the cookie token is stored.
-- role and wallet_address are fixed at login time.
CREATE TABLE session (
  token_hash     TEXT    PRIMARY KEY,
  user_id        INTEGER NOT NULL REFERENCES user (id) ON DELETE CASCADE,
  wallet_address TEXT    NOT NULL,
  role           TEXT    NOT NULL CHECK (role IN ('admin', 'user')),
  expires_at     INTEGER NOT NULL,
  created_at     INTEGER NOT NULL
);
CREATE INDEX idx_session_user ON session (user_id);
CREATE INDEX idx_session_expires ON session (expires_at);

-- SIWE nonces are stateless (HMAC-signed, nothing stored before login).
-- A nonce is recorded here when consumed, so it cannot be replayed.
CREATE TABLE used_siwe_nonce (
  nonce      TEXT    PRIMARY KEY,
  expires_at INTEGER NOT NULL
);
CREATE INDEX idx_used_siwe_nonce_expires ON used_siwe_nonce (expires_at);

-- A wallet is bound to a namespace, not to a single chain (it is also the login identity):
-- one verified EVM address can certify on every enabled EVM chain.
CREATE TABLE user_wallet (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id     INTEGER NOT NULL REFERENCES user (id) ON DELETE CASCADE,
  namespace   TEXT    NOT NULL CHECK (namespace IN ('eip155')),
  address     TEXT    NOT NULL,
  label       TEXT,
  is_primary  INTEGER NOT NULL DEFAULT 0 CHECK (is_primary IN (0, 1)),
  verified_at INTEGER NOT NULL,
  created_at  INTEGER NOT NULL,
  updated_at  INTEGER NOT NULL,
  UNIQUE (namespace, address)
);
CREATE INDEX idx_user_wallet_user ON user_wallet (user_id);

-- user_id NULL = system type available to everyone (e.g. "Generic").
CREATE TABLE document_type (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id    INTEGER REFERENCES user (id) ON DELETE CASCADE,
  name       TEXT    NOT NULL,
  is_system  INTEGER NOT NULL DEFAULT 0 CHECK (is_system IN (0, 1)),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX ux_document_type_user_name ON document_type (user_id, name);
CREATE UNIQUE INDEX ux_document_type_system_name ON document_type (name) WHERE user_id IS NULL;

INSERT INTO document_type (user_id, name, is_system, created_at, updated_at)
VALUES (NULL, 'Generic', 1, unixepoch(), unixepoch());

-- Hash-only document record. The hash is computed in the browser.
CREATE TABLE document (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id          INTEGER NOT NULL REFERENCES user (id) ON DELETE CASCADE,
  document_type_id INTEGER NOT NULL REFERENCES document_type (id) ON DELETE RESTRICT,
  title            TEXT    NOT NULL,
  hash_sha256      TEXT    NOT NULL CHECK (length(hash_sha256) = 64),
  created_at       INTEGER NOT NULL,
  updated_at       INTEGER NOT NULL
);
CREATE INDEX idx_document_user ON document (user_id);
CREATE INDEX idx_document_hash ON document (hash_sha256);

CREATE TABLE certification_request (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  document_id      INTEGER NOT NULL REFERENCES document (id) ON DELETE CASCADE,
  user_id          INTEGER NOT NULL REFERENCES user (id) ON DELETE CASCADE,
  user_wallet_id   INTEGER NOT NULL REFERENCES user_wallet (id) ON DELETE RESTRICT,
  chain_id         TEXT    NOT NULL,
  contract_address TEXT    NOT NULL,
  status           TEXT    NOT NULL DEFAULT 'awaiting_user_tx'
                   CHECK (status IN ('awaiting_user_tx', 'pending_confirmation', 'confirmed', 'failed')),
  error            TEXT,
  created_at       INTEGER NOT NULL,
  updated_at       INTEGER NOT NULL
);
CREATE INDEX idx_certification_request_user ON certification_request (user_id);
CREATE INDEX idx_certification_request_status ON certification_request (status);

-- One tx per request. Replaces registration_task + yii2-queue:
-- the cron monitor picks rows with status = 'submitted' and next_check_at <= now.
CREATE TABLE certification_tx (
  id                       INTEGER PRIMARY KEY AUTOINCREMENT,
  certification_request_id INTEGER NOT NULL UNIQUE REFERENCES certification_request (id) ON DELETE CASCADE,
  chain_id                 TEXT    NOT NULL,
  tx_hash                  TEXT    NOT NULL,
  status                   TEXT    NOT NULL DEFAULT 'submitted'
                           CHECK (status IN ('submitted', 'confirmed', 'failed', 'expired')),
  block_number             INTEGER,
  gas_used                 TEXT,
  check_attempts           INTEGER NOT NULL DEFAULT 0,
  next_check_at            INTEGER NOT NULL,
  confirmed_at             INTEGER,
  created_at               INTEGER NOT NULL,
  updated_at               INTEGER NOT NULL,
  UNIQUE (chain_id, tx_hash)
);
CREATE INDEX idx_certification_tx_due ON certification_tx (status, next_check_at);

CREATE TABLE audit_log (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id     INTEGER REFERENCES user (id) ON DELETE SET NULL,
  action      TEXT    NOT NULL,
  entity_type TEXT,
  entity_id   INTEGER,
  details     TEXT,
  ip_address  TEXT,
  created_at  INTEGER NOT NULL
);
CREATE INDEX idx_audit_log_user ON audit_log (user_id);
CREATE INDEX idx_audit_log_action ON audit_log (action);
