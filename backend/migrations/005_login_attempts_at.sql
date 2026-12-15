-- Sign-in attempts are kept one day (the audit log keeps them for good); the nightly tidy finds the old ones by time.
-- The limits now also count wrong passwords from one address, across names.
create index if not exists login_attempts_at on login_attempts (at);
create index if not exists login_attempts_ip on login_attempts (ip, at desc) where not ok;
