#!/usr/bin/env bash
# Backup/restore drill for an explicitly named disposable test database.
# Creates a unique restore target and leaves both it and the backup in place for inspection.
set -euo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
SOURCE_DB="${SOURCE_DB:?Set SOURCE_DB to a disposable database name ending in _test}"
TARGET_DB="${TARGET_DB:?Set TARGET_DB to a new name containing _restore_drill_}"
BACKUP_DIR="${BACKUP_DIR:?Set BACKUP_DIR to a dedicated scratch directory}"
DEFAULTS_FILE="${DEFAULTS_FILE:?Set DEFAULTS_FILE to a protected MySQL client file}"
[[ "${DRILL_CONFIRM:-}" == "YES" ]] || {
  echo "Set DRILL_CONFIRM=YES only after confirming SOURCE_DB is disposable." >&2
  exit 2
}
MYSQL_BIN="${CLIENT_BIN:-mysql}"
DUMP_BIN="${DUMP_BIN:-mysqldump}"

[[ "$SOURCE_DB" =~ (_test|_testing)$ ]] || {
  echo "SOURCE_DB must end in _test or _testing (for example tdc_qr_test)." >&2
  exit 2
}
[[ "$TARGET_DB" =~ _restore_drill_[A-Za-z0-9_]+$ ]] || {
  echo "TARGET_DB must be new and contain _restore_drill_." >&2
  exit 2
}

source_tables="$("$MYSQL_BIN" --defaults-extra-file="$DEFAULTS_FILE" -N -e \
  "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = '$SOURCE_DB' AND table_type = 'BASE TABLE'")"
[[ "$source_tables" =~ ^[0-9]+$ && "$source_tables" -gt 0 ]] || {
  echo "SOURCE_DB has no base tables or could not be inspected." >&2
  exit 1
}

target_tables="$("$MYSQL_BIN" --defaults-extra-file="$DEFAULTS_FILE" -N -e \
  "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = '$TARGET_DB' AND table_type = 'BASE TABLE'")"
[[ "$target_tables" == "0" ]] || {
  echo "TARGET_DB already exists with tables; choose a fresh target. No overwrite attempted." >&2
  exit 3
}

mkdir -p "$BACKUP_DIR"
if find "$BACKUP_DIR" -mindepth 1 -maxdepth 1 -print -quit | grep -q .; then
  echo "BACKUP_DIR must be an empty dedicated scratch directory; no existing files were touched." >&2
  exit 3
fi
backup_path="$(BACKUP_DIR="$BACKUP_DIR" DB_NAME="$SOURCE_DB" DEFAULTS_FILE="$DEFAULTS_FILE" \
  KEEP_DAYS=999999 DUMP_BIN="$DUMP_BIN" "$SCRIPT_DIR/backup.sh")"
DEFAULTS_FILE="$DEFAULTS_FILE" CLIENT_BIN="$MYSQL_BIN" "$SCRIPT_DIR/restore.sh" "$backup_path" "$TARGET_DB"

restored_tables="$("$MYSQL_BIN" --defaults-extra-file="$DEFAULTS_FILE" -N -e \
  "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = '$TARGET_DB' AND table_type = 'BASE TABLE'")"
[[ "$restored_tables" == "$source_tables" ]] || {
  echo "Table-count mismatch: source=$source_tables restored=$restored_tables." >&2
  exit 1
}

dump_hash() {
  local database="$1"
  "$DUMP_BIN" --defaults-extra-file="$DEFAULTS_FILE" --no-data --routines --skip-comments --compact \
    --skip-dump-date --no-tablespaces "$database" | sha256sum | awk '{print $1}'
}

data_hash() {
  local database="$1"
  "$DUMP_BIN" --defaults-extra-file="$DEFAULTS_FILE" --no-create-info --skip-triggers \
    --skip-comments --compact --skip-dump-date --skip-tz-utc --order-by-primary \
    --no-tablespaces "$database" | sha256sum | awk '{print $1}'
}

source_schema_hash="$(dump_hash "$SOURCE_DB")"
restored_schema_hash="$(dump_hash "$TARGET_DB")"
[[ "$source_schema_hash" == "$restored_schema_hash" ]] || {
  echo "Schema checksum mismatch." >&2
  exit 1
}

source_data_hash="$(data_hash "$SOURCE_DB")"
restored_data_hash="$(data_hash "$TARGET_DB")"
[[ "$source_data_hash" == "$restored_data_hash" ]] || {
  echo "Data checksum mismatch." >&2
  exit 1
}

while IFS= read -r table; do
  [[ -n "$table" ]] || continue
  check="$("$MYSQL_BIN" --defaults-extra-file="$DEFAULTS_FILE" -N -e \
    "CHECK TABLE \`$TARGET_DB\`.\`$table\`")"
  grep -q $'\tstatus\tOK$' <<<"$check" || {
    echo "CHECK TABLE failed for $TARGET_DB.$table: $check" >&2
    exit 1
  }
done < <("$MYSQL_BIN" --defaults-extra-file="$DEFAULTS_FILE" -N -e \
  "SELECT table_name FROM information_schema.tables WHERE table_schema = '$TARGET_DB' AND table_type = 'BASE TABLE' ORDER BY table_name")

echo "Backup/restore drill passed."
echo "Backup: $backup_path"
echo "Restored database: $TARGET_DB"
echo "Tables: $restored_tables"
echo "Schema SHA-256: $restored_schema_hash"
echo "Data SHA-256: $restored_data_hash"
