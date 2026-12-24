-- Total QMS Audit Management — Cloudflare D1 Authentication & OTP Schema
-- Compatible with existing Firebase Authentication & userAccounts records (no password resets).

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  registration_id TEXT UNIQUE,
  firebase_uid TEXT UNIQUE,
  username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  full_name TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'Executive / Officer',
  requested_role TEXT,
  department TEXT NOT NULL DEFAULT 'Quality Operations',
  designation TEXT NOT NULL DEFAULT '',
  requested_factory_name TEXT NOT NULL DEFAULT '',
  assigned_factory_ids_json TEXT NOT NULL DEFAULT '[]',
  password_hash TEXT NOT NULL DEFAULT '',
  salt TEXT NOT NULL DEFAULT '',
  hash_algorithm TEXT NOT NULL DEFAULT 'pbkdf2-sha256',
  status TEXT NOT NULL DEFAULT 'Pending',
  status_reason TEXT,
  email_verified INTEGER NOT NULL DEFAULT 0,
  email_verified_at TEXT,
  approval_status TEXT NOT NULL DEFAULT 'Pending',
  approved_by TEXT,
  approved_at TEXT,
  rejected_by TEXT,
  rejected_at TEXT,
  rejection_reason TEXT,
  is_primary_super_admin INTEGER NOT NULL DEFAULT 0,
  failed_login_attempts INTEGER NOT NULL DEFAULT 0,
  locked_until INTEGER,
  created_at TEXT NOT NULL,
  updated_at TEXT,
  last_login_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_users_email ON users(email);
CREATE INDEX IF NOT EXISTS idx_users_username ON users(username);
CREATE INDEX IF NOT EXISTS idx_users_approval_status ON users(approval_status);
CREATE INDEX IF NOT EXISTS idx_users_firebase_uid ON users(firebase_uid);

CREATE TABLE IF NOT EXISTS otp_records (
  id TEXT PRIMARY KEY,
  user_id TEXT,
  email TEXT NOT NULL COLLATE NOCASE,
  purpose TEXT NOT NULL,
  code_hash TEXT NOT NULL,
  salt TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 5,
  used INTEGER NOT NULL DEFAULT 0,
  requested_by_ip TEXT NOT NULL DEFAULT 'unknown',
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_otp_email_purpose ON otp_records(email, purpose, used);
CREATE INDEX IF NOT EXISTS idx_otp_expires ON otp_records(expires_at);

CREATE TABLE IF NOT EXISTS otp_rate_limits (
  rate_key TEXT PRIMARY KEY,
  timestamps_json TEXT NOT NULL DEFAULT '[]',
  last_sent_at INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS pre_auth_tokens (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  purpose TEXT NOT NULL,
  ip TEXT NOT NULL DEFAULT 'unknown',
  expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_pre_auth_expires ON pre_auth_tokens(expires_at);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  ip TEXT NOT NULL DEFAULT 'unknown',
  expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at);

CREATE TABLE IF NOT EXISTS login_history (
  id TEXT PRIMARY KEY,
  user_id TEXT,
  username TEXT NOT NULL,
  email TEXT,
  role TEXT,
  login_type TEXT NOT NULL,
  status TEXT NOT NULL,
  reason TEXT,
  ip TEXT NOT NULL DEFAULT 'unknown',
  user_agent TEXT NOT NULL DEFAULT 'Unknown',
  timestamp TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_login_history_ts ON login_history(timestamp DESC);

CREATE TABLE IF NOT EXISTS security_alerts (
  id TEXT PRIMARY KEY,
  severity TEXT NOT NULL,
  type TEXT NOT NULL,
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  target_username TEXT,
  ip TEXT,
  acknowledged INTEGER NOT NULL DEFAULT 0,
  acknowledged_by TEXT,
  acknowledged_at TEXT,
  timestamp TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS security_logs (
  id TEXT PRIMARY KEY,
  actor_id TEXT,
  actor_username TEXT NOT NULL,
  actor_role TEXT,
  action TEXT NOT NULL,
  target_user_id TEXT,
  target_username TEXT,
  details TEXT NOT NULL,
  ip TEXT NOT NULL DEFAULT 'unknown',
  timestamp TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS app_state (
  key TEXT PRIMARY KEY,
  value_json TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
