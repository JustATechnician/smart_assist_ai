#!/usr/bin/env bash
set -euo pipefail

echo "Initializing SmartAssist AI schema inside Docker..."

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" <<'SQL'
CREATE TABLE IF NOT EXISTS schema_migrations (
    filename VARCHAR(255) PRIMARY KEY,
    applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
SQL

for file in /docker-entrypoint-initdb.d/migrations/*.sql; do
    filename=$(basename "$file")
    echo "-> Applying migration: $filename"
    psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" -f "$file"
    psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" \
        -c "INSERT INTO schema_migrations (filename) VALUES ('$filename') ON CONFLICT DO NOTHING;"
done

for seed in /docker-entrypoint-initdb.d/seeds/*.sql; do
    [ -e "$seed" ] || continue
    echo "-> Applying seed: $(basename "$seed")"
    psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" -f "$seed"
done

echo "Docker database initialization complete."