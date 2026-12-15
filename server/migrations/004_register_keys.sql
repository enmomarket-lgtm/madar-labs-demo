-- A delivery sent twice by accident (a second press, an answer lost on the way and the form sent again) is registered once.
-- Each form sends a key of its own with the delivery; a second send with the same key gets back the receipt the first one made.
create table register_keys (
  key text primary key,
  user_id uuid not null references users(id) on delete cascade,
  receipt_id text references receipts(id) on delete cascade,
  created_at timestamptz not null default now()
);
-- kept two days, which is far longer than any form waits for its answer
create index register_keys_age on register_keys (created_at);
