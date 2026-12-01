#!/usr/bin/env bash
# Disaster recovery: restore a verified archive into a NEW database WITH owners and
# grants, so the site can be switched to it (docs/DEPLOY_PRODUCTION.md, section 15).
# Unlike restore.sh (an inspection copy without owners), this one recreates the
# database exactly: roles must already exist in the cluster (same cluster: they do; a
# new cluster: run new-database-roles.sql, finance-admin-role.sql and backup-reader.sql
# first, without migrations). Never overwrites or drops anything.
#   PGHOST=... PGUSER=<superuser> bash restore-full.sh <archive.dump.gpg> <new_database>
# The new database name must start with synyp_ and must not exist yet. Prints the
# business manifest of the restored database for comparison with the source.
set -euo pipefail
umask 077
here=$(cd "$(dirname -- "$0")" && pwd)
manifest=${MANIFEST_SQL:-$here/../postgres/business-manifest.sql}
: "${PGHOST:?}" "${PGUSER:?superuser of the cluster}"
archive=$(realpath -- "${1:?encrypted archive}")
target=${2:?new database name}
[[ "$target" =~ ^synyp_[a-z0-9_]+$ ]] || { echo "restore-full: name must match synyp_[a-z0-9_]+" >&2; exit 2; }
base=$(basename -- "$archive")
[[ "$base" =~ ^synyp-[a-zA-Z0-9.-]+\.dump\.gpg$ ]] || exit 2
cd "$(dirname -- "$archive")"
expected=$(cut -d' ' -f1 "$base.sha256")
[[ "$expected" =~ ^[a-f0-9]{64}$ ]]
printf '%s  %s\n' "$expected" "$base" | sha256sum --check --status
psql_admin() { psql -XAtq --no-password -v ON_ERROR_STOP=1 -d postgres "$@"; }
[[ "$(psql_admin -c "SELECT rolsuper FROM pg_roles WHERE rolname = current_user")" == t ]] \
  || { echo "restore-full: run as a superuser of the cluster" >&2; exit 2; }
[[ -z "$(psql_admin -c "SELECT 1 FROM pg_database WHERE datname = '$target'")" ]] \
  || { echo "restore-full: database $target already exists" >&2; exit 3; }
for role in synyp_owner synyp_migrator synyp_runtime synyp_finance_admin synyp_backup; do
  [[ "$(psql_admin -c "SELECT count(*) FROM pg_roles WHERE rolname = '$role'")" == 1 ]] \
    || { echo "restore-full: role $role is missing in this cluster" >&2; exit 3; }
done
# Validate the complete encrypted stream before creating anything.
gpg --batch --decrypt "$archive" >/dev/null
psql_admin -c "CREATE DATABASE \"$target\" TEMPLATE template0 ENCODING 'UTF8'"
# Database-level settings are not part of pg_dump: the same as new-database-roles.sql.
psql -XAtq --no-password -v ON_ERROR_STOP=1 -d "$target" <<SQL
REVOKE ALL ON DATABASE "$target" FROM PUBLIC;
GRANT CONNECT ON DATABASE "$target" TO synyp_migrator, synyp_runtime, synyp_finance_admin, synyp_backup;
GRANT CREATE ON DATABASE "$target" TO synyp_owner;
ALTER ROLE synyp_migrator IN DATABASE "$target" SET role TO synyp_owner;
SQL
# Owners, grants, extension, functions and triggers come from the dump. Triggers and
# constraints are created after the data is loaded (pg_dump post-data section), so the
# guards do not rewrite restored rows.
gpg --batch --decrypt "$archive" | pg_restore --exit-on-error --single-transaction -d "$target"
if [[ -f "$manifest" ]]; then
  psql -XAtq --no-password -v ON_ERROR_STOP=1 -d "$target" -f "$manifest"
else
  echo "restore-full: manifest SQL not found ($manifest); compare it separately." >&2
fi
echo "restore-full: $target restored; compare the manifest with the source before switching." >&2
