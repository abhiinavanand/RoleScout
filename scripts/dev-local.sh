#!/usr/bin/env bash
set -euo pipefail

project_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$project_root"

postgres_bin="$(command -v pg_ctl || true)"
if [[ -z "$postgres_bin" && -x /Applications/Postgres.app/Contents/Versions/latest/bin/pg_ctl ]]; then
  postgres_bin=/Applications/Postgres.app/Contents/Versions/latest/bin/pg_ctl
fi
if [[ -z "$postgres_bin" ]]; then
  echo "PostgreSQL is required. Install PostgreSQL or Postgres.app." >&2
  exit 1
fi
postgres_bin_dir="$(dirname "$postgres_bin")"

redis_bin="$(command -v redis-server || true)"
if [[ -z "$redis_bin" ]]; then
  echo "Redis is required. Install Redis and make redis-server available on PATH." >&2
  exit 1
fi

if [[ ! -f server/.env ]]; then
  cp .env.example server/.env
  secret="$(node -e 'process.stdout.write(require("node:crypto").randomBytes(32).toString("hex"))')"
  node - "$secret" <<'NODE'
const fs = require('node:fs');
const path = 'server/.env';
const secret = process.argv[2];
const content = fs.readFileSync(path, 'utf8')
  .replace(/^DATABASE_URL=.*$/m, `DATABASE_URL=postgresql://${process.env.USER}@localhost:5432/rolescout?schema=public`)
  .replace(/^AUTH_SECRET=.*$/m, `AUTH_SECRET=${secret}`);
fs.writeFileSync(path, content, { mode: 0o600 });
NODE
  echo "Created server/.env for local development."
fi

mkdir -p .local/postgres .local/redis
if ! "$postgres_bin_dir/pg_isready" -h 127.0.0.1 -p 5432 -q; then
  if [[ ! -f .local/postgres/PG_VERSION ]]; then
    "$postgres_bin_dir/initdb" -D .local/postgres -A trust --no-instructions >/dev/null
  fi
  "$postgres_bin" -D .local/postgres -l "$project_root/.local/postgres.log" -o '-h 127.0.0.1 -p 5432' start
fi

if ! redis-cli -h 127.0.0.1 -p 6379 ping 2>/dev/null | rg -q '^PONG$'; then
  "$redis_bin" --bind 127.0.0.1 --port 6379 --daemonize yes \
    --dir "$project_root/.local/redis" --pidfile "$project_root/.local/redis.pid" \
    --logfile "$project_root/.local/redis.log"
fi

database_url="$(node -e 'require("dotenv").config({path:"server/.env"});process.stdout.write(process.env.DATABASE_URL || "")')"
if [[ -z "$database_url" ]]; then
  echo "DATABASE_URL is missing from server/.env." >&2
  exit 1
fi
database_name="$(node -e 'const u=new URL(process.argv[1]);process.stdout.write(u.pathname.slice(1))' "$database_url")"
if ! DATABASE_URL="$database_url" "$postgres_bin_dir/psql" -d "$database_name" -Atqc 'SELECT 1' >/dev/null 2>&1; then
  "$postgres_bin_dir/createdb" "$database_name"
fi

npm run prisma:generate --workspace server
DATABASE_URL="$database_url" npx prisma migrate deploy --schema server/prisma/schema.prisma

npm run dev --workspace server &
api_pid=$!
npm run worker --workspace server &
worker_pid=$!
npm run dev --workspace client &
client_pid=$!

cleanup() {
  kill "$api_pid" "$worker_pid" "$client_pid" 2>/dev/null || true
  wait "$api_pid" "$worker_pid" "$client_pid" 2>/dev/null || true
}
trap cleanup EXIT INT TERM
echo "RoleScout is starting at http://localhost:5173"
wait "$api_pid"
