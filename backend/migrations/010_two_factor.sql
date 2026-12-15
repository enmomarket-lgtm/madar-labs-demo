-- Two-step sign-in: a code from an authenticator app after the password.
alter table users
  add column if not exists totp_key text,          -- the app's key, sealed with SECRET_KEY ("v1:…"), or "plain:…" until one is set
  add column if not exists totp_pending text,      -- a key being set up, until its first code is confirmed
  add column if not exists totp_on_at timestamptz,
  add column if not exists totp_step bigint;       -- the last code used: a code opens once

-- one-time codes for a lost phone; only their hashes
create table if not exists recovery_codes (
  user_id uuid not null references users (id) on delete cascade,
  code_hash text not null,
  used_at timestamptz,
  primary key (user_id, code_hash)
);

-- a password that was right, waiting for its code: five minutes, a few tries
create table if not exists login_challenges (
  token_hash text primary key,
  user_id uuid not null references users (id) on delete cascade,
  ip text not null default '',
  lang text,
  expires_at timestamptz not null,
  tries integer not null default 0
);

-- wrong codes are counted apart from wrong passwords: far fewer are allowed
alter table login_attempts add column if not exists kind text not null default 'password';
create index if not exists login_attempts_codes on login_attempts (lower(username), at desc) where kind = 'code' and not ok;

-- a browser where this person signed in before: guessing from elsewhere cannot lock them out of it
create table if not exists known_devices (
  token_hash text primary key,
  user_id uuid not null references users (id) on delete cascade,
  created_at timestamptz not null,
  seen_at timestamptz not null
);
alter table login_attempts add column if not exists device text;

-- when a session last proved who it is (password, and code): sensitive steps of an administrator need it recent
alter table sessions add column if not exists confirmed_at timestamptz;
update sessions set confirmed_at = created_at where confirmed_at is null;

-- a password given by an administrator works for three days, then a new one must be asked for
alter table users add column if not exists password_until timestamptz;

-- the role in which a step was taken: someone moved to another role can no longer take it back
alter table receipt_undo add column if not exists by_role text;
