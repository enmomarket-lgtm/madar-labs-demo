-- Madar Labs: the archive of years, and the files kept with a record.

-- One line per record of the three systems, written whenever the record is saved (server/src/archive.ts).
-- The archive, the search box and the reports ask this table, so a screen never has to be sent every record there is.
create table archive_index (
  kind text not null check (kind in ('raw', 'existing', 'new')),
  id text not null,
  -- when the record was opened, in milliseconds: the screens count and compare in the reader's own time zone
  date bigint not null,
  name text not null,
  name_key text not null,
  who text not null default '',
  who_key text not null default '',
  people text[] not null default '{}',
  -- receipts only: the chemists a sample was given to or taken by
  chemists text[] not null default '{}',
  sub text not null default '',
  lot text not null default '',
  supplier text not null default '',
  supplier_id text not null default '',
  material_id text not null default '',
  versions integer not null default 0,
  -- what the search box looks in, without case or accents. Never a test result.
  text text not null,
  -- as the lab sees the record
  state text not null,
  grp text not null,
  stage text not null,
  stage_pos integer not null,
  -- as the warehouse, the quality officer and Purchasing see it; null for what stays inside the lab
  out_state text,
  out_grp text,
  out_stage text,
  out_stage_pos integer,
  -- receipts only, for the lab only: the tests that were outside the standard
  failed text[] not null default '{}',
  primary key (kind, id)
);
create index archive_index_date on archive_index (date desc);
create index archive_index_raw_date on archive_index (date desc) where kind = 'raw';
create index archive_index_supplier on archive_index (supplier_id) where kind = 'raw';
create index archive_index_material on archive_index (material_id) where kind = 'raw';

-- Searching inside words is faster with this extension. Where the database does not offer it, the search still works.
do $$ begin
  create extension if not exists pg_trgm;
  create index archive_index_text on archive_index using gin (text gin_trgm_ops);
exception when others then
  raise notice 'pg_trgm is not available: the archive search reads the whole index';
end $$;

-- Small facts the server keeps about its own data (which shape the archive index was built in).
create table meta (
  key text primary key,
  value text not null
);

-- the lot of a material from a supplier, however it was typed: finds a delivery registered twice
create index receipts_lot on receipts (material_id, supplier_id, lower(lot));
-- the working list: what is finished lately
create index receipts_done on receipts ((coalesce(done_at, created_at)) desc);

-- A file kept with a record: the supplier's certificate. It is stored here, beside the records, so one backup holds everything.
create table files (
  id uuid primary key default gen_random_uuid(),
  -- null until a record names the file; a file nobody named is removed after a day
  receipt_id text references receipts (id) on delete cascade,
  name text not null,
  mime text not null check (mime in ('application/pdf', 'image/jpeg', 'image/png')),
  size integer not null,
  sha256 text not null,
  data bytea not null,
  uploaded_by uuid references users (id),
  uploaded_at timestamptz not null default now()
);
create index files_receipt on files (receipt_id);
create index files_unclaimed on files (uploaded_at) where receipt_id is null;
