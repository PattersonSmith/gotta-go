#!/bin/bash
# Runs the migrations and tests/plus.sql on a throwaway local Postgres 16.
set -euo pipefail
cd "$(dirname "$0")/.."
bin=${PGBIN:-/usr/lib/postgresql/16/bin}
dir=$(mktemp -d); run=(); [ "$(id -u)" = 0 ] && { chown postgres "$dir"; run=(runuser -u postgres --); }
"${run[@]}" "$bin/initdb" -D "$dir/db" -A trust >/dev/null
"${run[@]}" "$bin/pg_ctl" -D "$dir/db" -o "-k $dir -c listen_addresses=''" -w start >/dev/null
trap '"${run[@]}" "$bin/pg_ctl" -D "$dir/db" -m immediate stop >/dev/null; rm -rf "$dir"' EXIT
sql() { "${run[@]}" "$bin/psql" -h "$dir" -q -v ON_ERROR_STOP=1 postgres "$@"; }
sql -c 'create role anon; create role authenticated; create role service_role bypassrls;'
cat supabase/migrations/*.sql | sql
cat tests/plus.sql | sql -o /dev/null
echo 'ok   database'
