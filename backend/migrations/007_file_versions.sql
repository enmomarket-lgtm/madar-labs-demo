-- Development and project files: each save counts, and the version a save replaces is kept.
-- A save built on a version a colleague has since replaced is refused instead of erasing their change.
alter table developments add column if not exists version integer not null default 1;
alter table developments add column if not exists saved_by uuid references users (id) on delete set null;
alter table projects add column if not exists version integer not null default 1;
alter table projects add column if not exists saved_by uuid references users (id) on delete set null;

create table if not exists development_history (
  id bigserial primary key,
  development_id text not null references developments (id) on delete cascade,
  version integer not null,
  doc jsonb not null,
  replaced_by uuid references users (id) on delete set null,
  replaced_at timestamptz not null default now()
);
create index if not exists development_history_file on development_history (development_id, version desc);

create table if not exists project_history (
  id bigserial primary key,
  project_id text not null references projects (id) on delete cascade,
  version integer not null,
  doc jsonb not null,
  replaced_by uuid references users (id) on delete set null,
  replaced_at timestamptz not null default now()
);
create index if not exists project_history_file on project_history (project_id, version desc);
