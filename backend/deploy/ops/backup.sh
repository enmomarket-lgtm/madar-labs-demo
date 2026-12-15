#!/bin/sh
# Dated copies of the whole database, written to $BACKUP_DIR and checked before they are kept.
#   backup.sh         one copy now, then one every BACKUP_EVERY_HOURS, for ever (what the `backup` service of docker-compose runs)
#   backup.sh once    one copy now, then stop
# The database is the one the standard PostgreSQL variables point at: PGHOST, PGPORT, PGUSER, PGPASSWORD, PGDATABASE.
# Copies older than BACKUP_KEEP_DAYS are removed, but never the newest one.
# On a new installation the first copy waits (up to BACKUP_WAIT_SECONDS) until the server has made its tables.
set -eu
# a copy holds every account and record: readable by this machine's owner only
umask 077

: "${BACKUP_DIR:=/backups}" "${BACKUP_EVERY_HOURS:=24}" "${BACKUP_KEEP_DAYS:=30}" "${BACKUP_WAIT_SECONDS:=180}"
mkdir -p "$BACKUP_DIR"
chmod 700 "$BACKUP_DIR" 2>/dev/null || true

once() {
  stamp=$(date -u +%Y%m%d-%H%M%S)
  partial="$BACKUP_DIR/.madar-$stamp.partial"
  file="$BACKUP_DIR/madar-$stamp.dump"
  # written under another name first: a copy that is cut short is never taken for a good one
  if pg_dump --format=custom --no-owner --no-privileges --file="$partial" && pg_restore --list "$partial" > /dev/null; then
    mv "$partial" "$file"
    echo "[backup] $(date -u +%Y-%m-%dT%H:%M:%SZ) wrote $file ($(wc -c < "$file" | tr -d ' ') bytes)"
    # the copy just made stays whatever happens; older ones leave after BACKUP_KEEP_DAYS
    find "$BACKUP_DIR" -maxdepth 1 -type f -name 'madar-*.dump' ! -name "madar-$stamp.dump" -mtime "+$BACKUP_KEEP_DAYS" -delete
    find "$BACKUP_DIR" -maxdepth 1 -type f -name '.madar-*.partial' -mtime +1 -delete
  else
    [ -f "$partial" ] && unlink "$partial"
    echo "[backup] $(date -u +%Y-%m-%dT%H:%M:%SZ) FAILED: no copy was written" >&2
    return 1
  fi
}

# On a new installation this service starts before the server has brought the database up to date:
# a copy made then would hold nothing and still look like a good one.
wait_for_tables() {
  waited=0
  while [ "$waited" -lt "$BACKUP_WAIT_SECONDS" ]; do
    if [ "$(psql -X -At -c 'select count(*) > 0 from schema_migrations' 2>/dev/null)" = "t" ]; then return 0; fi
    [ "$waited" -eq 0 ] && echo "[backup] $(date -u +%Y-%m-%dT%H:%M:%SZ) waiting for the server to make its tables"
    sleep 2
    waited=$((waited + 2))
  done
  echo "[backup] $(date -u +%Y-%m-%dT%H:%M:%SZ) no tables after ${BACKUP_WAIT_SECONDS}s: is the server running? Copying what is there" >&2
}

if [ "${1:-}" = "once" ]; then once; exit $?; fi
wait_for_tables
while true; do
  once || true
  sleep $((BACKUP_EVERY_HOURS * 3600))
done
