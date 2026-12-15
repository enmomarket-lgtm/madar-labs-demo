-- Madar Labs: first schema.
-- A receipt is kept whole in `doc` (the same shape the screens use and the rules judge);
-- the columns beside it are copies made at every write, for searching, sorting and counting.

create table users (
  id uuid primary key default gen_random_uuid(),
  username text not null,
  name text not null,
  role text not null check (role in ('wh', 'qc', 'dep', 'chem', 'mgr', 'pur')),
  admin boolean not null default false,
  active boolean not null default true,
  password_hash text not null,
  must_change_password boolean not null default false,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz
);
create unique index users_username_key on users (lower(username));
-- records show people by name, so two accounts never share one
create unique index users_name_key on users (lower(name));

create table sessions (
  token_hash text primary key,
  user_id uuid not null references users (id) on delete cascade,
  created_at timestamptz not null default now(),
  seen_at timestamptz not null default now(),
  expires_at timestamptz not null
);
create index sessions_user on sessions (user_id);

create table login_attempts (
  id bigint generated always as identity primary key,
  username text not null,
  ip text not null default '',
  ok boolean not null,
  at timestamptz not null default now()
);
create index login_attempts_recent on login_attempts (lower(username), at desc);

create table departments (
  name text primary key,
  position integer not null default 0
);

create table suppliers (
  id text primary key,
  name text not null,
  -- the name without case or accents: "Océane" and "oceane" are one supplier
  name_key text not null unique,
  origin text not null default '',
  created_at timestamptz not null default now()
);

create table materials (
  id text primary key,
  code text not null unique,
  name text not null,
  unit text not null default 'kg',
  kind text not null default 'raw' check (kind in ('raw', 'compound')),
  supplier_ids text[] not null default '{}',
  tests jsonb not null default '[]',
  prod boolean not null default false,
  stab boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- every saved version of a material and its standards, so an old limit can always be found again
create table material_history (
  id bigint generated always as identity primary key,
  material_id text not null references materials (id),
  saved_at timestamptz not null default now(),
  saved_by uuid references users (id),
  doc jsonb not null
);
create index material_history_material on material_history (material_id, id);

create sequence receipt_num start 1;

create table receipts (
  id text primary key,
  num integer not null unique,
  material_id text not null references materials (id),
  supplier_id text not null references suppliers (id),
  name text not null,
  lot text not null,
  order_no text not null default '',
  kind text not null default 'delivery',
  application text not null default '',
  state text not null,
  created_at timestamptz not null,
  release_at timestamptz,
  released boolean not null default false,
  done_at timestamptz,
  chemist_id uuid references users (id),
  assigned_ids uuid[] not null default '{}',
  doc jsonb not null,
  version integer not null default 1,
  updated_at timestamptz not null default now()
);
create index receipts_created on receipts (created_at desc);
create index receipts_state on receipts (state);
create index receipts_material on receipts (material_id);
create index receipts_supplier on receipts (supplier_id);
create index receipts_release_due on receipts (release_at) where release_at is not null and not released;

-- what a receipt looked like before its last final step, and who did that step: only they can take it back
create table receipt_undo (
  receipt_id text primary key references receipts (id) on delete cascade,
  by_id uuid not null references users (id),
  doc jsonb not null,
  notices jsonb not null default '[]',
  created_at timestamptz not null default now()
);

-- alerts: to everyone with a role, or to one person
create table notices (
  id uuid primary key default gen_random_uuid(),
  to_role text,
  to_user uuid references users (id) on delete cascade,
  kind text not null,
  receipt_id text not null references receipts (id) on delete cascade,
  test text not null default '',
  value text not null default '',
  created_at timestamptz not null,
  check (to_role is not null or to_user is not null)
);
create index notices_role on notices (to_role, created_at desc);
create index notices_user on notices (to_user, created_at desc);
create index notices_receipt on notices (receipt_id);

create table notice_reads (
  notice_id uuid not null references notices (id) on delete cascade,
  user_id uuid not null references users (id) on delete cascade,
  primary key (notice_id, user_id)
);

create table developments (
  id text primary key,
  doc jsonb not null,
  updated_at timestamptz not null default now()
);

create table projects (
  id text primary key,
  doc jsonb not null,
  updated_at timestamptz not null default now()
);

-- Who did what, and when. Rows are only ever added: a step taken back is a new row, not a missing one.
create table audit_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  user_id uuid,
  actor text not null default '',
  action text not null,
  target text not null default '',
  detail jsonb not null default '{}'
);
create index audit_log_target on audit_log (target, id);

create function audit_log_is_append_only() returns trigger language plpgsql as $$
begin
  raise exception 'audit_log is append-only';
end $$;
create trigger audit_log_no_change before update or delete on audit_log
  for each row execute function audit_log_is_append_only();
