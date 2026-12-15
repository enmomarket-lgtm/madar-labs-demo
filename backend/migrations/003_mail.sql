-- Alerts by e-mail: where a person's alerts are also sent, and the letters waiting to leave.

alter table users add column email text;
alter table users add column email_alerts boolean not null default true;
-- the language the person reads the product in, as their browser last said: their letters are written in it
alter table users add column lang text check (lang in ('ar', 'fr', 'en'));

-- One line per letter. It is written in the same step as its alert and sent afterwards, so a mail server that is slow
-- or down never holds a save back. The alert is looked up again when the letter leaves: if it was withdrawn in the
-- meantime (a result corrected, a step taken back), the letter is dropped instead.
create table mail_outbox (
  id uuid primary key default gen_random_uuid(),
  notice_id uuid not null,
  user_id uuid not null references users (id) on delete cascade,
  kind text not null,
  receipt_id text not null references receipts (id) on delete cascade,
  test text not null default '',
  created_at timestamptz not null,
  send_after timestamptz not null,
  attempts integer not null default 0,
  last_error text,
  sent_at timestamptz,
  gave_up_at timestamptz
);
create index mail_outbox_due on mail_outbox (send_after) where sent_at is null and gave_up_at is null;
create index mail_outbox_told on mail_outbox (user_id, receipt_id, kind, test) where sent_at is not null;
