-- The trail already refuses an edit or a deletion of a row. Emptying the whole table at once is refused too.
-- Only the demo's reset may do it: it says so for its own transaction (set local madar.reset = 'on').
create or replace function audit_log_not_emptied() returns trigger language plpgsql as $$
begin
  if coalesce(current_setting('madar.reset', true), '') = 'on' then return null; end if;
  raise exception 'audit_log is append-only: it cannot be emptied';
end $$;

drop trigger if exists audit_log_no_truncate on audit_log;
create trigger audit_log_no_truncate before truncate on audit_log
  for each statement execute function audit_log_not_emptied();
