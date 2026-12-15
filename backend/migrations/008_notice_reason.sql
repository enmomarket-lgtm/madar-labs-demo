-- Purchasing answers the supplier: its alert about a concession or a rejection carries the reason the manager wrote.
-- Nobody else's alert does.
alter table notices add column if not exists why text not null default '';
