#!/usr/bin/env bash
set -euo pipefail

DB_URL="${DATABASE_URL:-postgres://postgres:postgres@localhost:5432/smartassist}"
MIGRATIONS_DIR="$(cd "$(dirname "$0")/../migrations" && pwd)"

echo "Applying SmartAssist AI database migrations..."

psql "$DB_URL" -v ON_ERROR_STOP=1 <<'SQL'
CREATE TABLE IF NOT EXISTS schema_migrations (
    filename VARCHAR(255) PRIMARY KEY,
    applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
SQL

for file in "$MIGRATIONS_DIR"/*.sql; do
    [ -e "$file" ] || continue
    filename=$(basename "$file")
    escaped_name=${filename//\'/\'\'}
    already_applied=$(psql "$DB_URL" -tAc "SELECT 1 FROM schema_migrations WHERE filename = '$escaped_name';")
    if [ "$already_applied" != "1" ]; then
        echo "-> Running $filename"
        psql "$DB_URL" -v ON_ERROR_STOP=1 -f "$file"
        psql "$DB_URL" -v ON_ERROR_STOP=1 -c "INSERT INTO schema_migrations (filename) VALUES ('$escaped_name') ON CONFLICT DO NOTHING;"
    else
        echo "-> Skipping $filename (already applied)"
    fi
done

echo "All migrations applied successfully."