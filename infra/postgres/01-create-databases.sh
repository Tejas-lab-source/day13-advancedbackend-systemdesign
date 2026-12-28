#!/bin/sh
# Runs once, when the database volume is empty.
# One database and one login per service. A service cannot even connect to another service's database.
set -eu
for service in orders inventory payment shipping notifications dashboard; do
  psql -v ON_ERROR_STOP=1 -v service="$service" -v password="$SERVICE_DB_PASSWORD" -U postgres <<'SQL'
CREATE ROLE :"service" LOGIN PASSWORD :'password';
CREATE DATABASE :"service" OWNER :"service";
REVOKE CONNECT ON DATABASE :"service" FROM PUBLIC;
SQL
done
