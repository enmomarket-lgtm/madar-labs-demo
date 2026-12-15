#!/bin/sh
# Puts a copy made by backup.sh back: every table returns to what it held when the copy was made.
#   restore.sh /backups/madar-YYYYMMDD-HHMMSS.dump
# Stop the server first, so nobody writes while the records are replaced; start it again afterwards.
# The database is the one the standard PostgreSQL variables point at: PGHOST, PGPORT, PGUSER, PGPASSWORD, PGDATABASE.
set -eu

file="${1:?Usage: restore.sh /backups/madar-YYYYMMDD-HHMMSS.dump}"
[ -f "$file" ] || { echo "[restore] no such file: $file" >&2; exit 1; }
# a file that cannot be read is refused before anything is touched
pg_restore --list "$file" > /dev/null
# Emptied, then filled, in ONE transaction: "--clean" alone fails once an update has added a table that points at another
# one; and if anything goes wrong on the way, nothing was emptied: the database stays exactly as it was.
# The server gives its working role (madar_app) its rights again when it starts.
{ echo 'set client_min_messages = warning; drop schema public cascade; create schema public;'; pg_restore --no-owner --no-privileges --file=- "$file"; } \
  | psql -X --single-transaction -v ON_ERROR_STOP=1 --quiet --dbname="${PGDATABASE:?Set PGDATABASE}" > /dev/null
echo "[restore] $(date -u +%Y-%m-%dT%H:%M:%SZ) the database is back to $file"
