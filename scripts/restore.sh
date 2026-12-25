#!/usr/bin/env bash
# กู้ database กับไฟล์แนบจากชุดสำรอง
# ทดลอง ไม่แตะข้อมูลจริง: bash scripts/restore.sh --check <โฟลเดอร์>
# กู้จริง ทับข้อมูลปัจจุบัน: bash scripts/restore.sh <โฟลเดอร์>
set -euo pipefail
umask 077

COMPOSE="$(cd "$(dirname "$0")/.." && pwd)/docker-compose.server.yml"
LOCK_DIR="$HOME/comcamp38-backups/auto"

dc() { docker compose -f "$COMPOSE" "$@"; }
pg() { dc exec -T postgres "$@"; }
in_data() { dc run --rm --no-deps -T rustfs-permission sh -ec "$1"; }
fail() { echo "ไม่สำเร็จ: $*" >&2; exit 1; }

check=false
if [ "${1:-}" = --check ]; then check=true; shift; fi
[ $# -eq 1 ] || fail "ใช้: restore.sh [--check] <โฟลเดอร์สำรอง>"
dir="$1"
[ -f "$dir/db.dump" ] && [ -f "$dir/files.tar" ] ||
  fail "ใน $dir ต้องมี db.dump และ files.tar"

mkdir -p "$LOCK_DIR"
exec 9>"$LOCK_DIR/.lock"
flock -n 9 || fail "มี backup หรือ restore อื่นรันอยู่"

# เช็กไฟล์ก่อนแตะอะไร
pg pg_restore -l <"$dir/db.dump" >/dev/null || fail "อ่าน db.dump ไม่ได้"
tar -tf "$dir/files.tar" | grep '^\./comcamp38/' >/dev/null ||
  fail "อ่าน files.tar ไม่ได้ หรือไม่มี bucket comcamp38"

# ชื่อไม่ซ้ำใคร จึงไม่มีทางลบ database อื่น
id="$(date +%Y%m%d%H%M%S)_$$"

if $check; then
  db="restore_check_$id"
  pg createdb -U app_user -T template0 "$db" </dev/null
  trap 'pg dropdb -U app_user "$db" </dev/null || echo "ลบ $db ไม่ได้ ให้ลบเอง" >&2' EXIT
  trap 'exit 1' INT TERM HUP
  pg pg_restore -U app_user -d "$db" --exit-on-error <"$dir/db.dump" ||
    fail "กู้ db.dump ไม่ได้"
  echo "จำนวนแถวแต่ละตาราง"
  pg psql -X -U app_user -d "$db" -At -F ' ' -v ON_ERROR_STOP=1 <<'SQL' || fail "นับแถวไม่ได้"
SELECT format('SELECT %L, count(*) FROM %I', tablename, tablename)
FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename \gexec
SQL
  echo "ชุดนี้กู้ได้ ไม่ได้แตะข้อมูลจริง"
  exit
fi

echo "จะเอาข้อมูลจาก $dir ไปทับ database และไฟล์แนบที่ใช้อยู่ เว็บจะหยุดชั่วคราว"
echo "ข้อมูลปัจจุบันจะหาย ถ้ายังอ่านได้ให้รัน backup.sh ก่อน"
read -r -p "พิมพ์ RESTORE เพื่อยืนยัน: " answer || true
[ "${answer:-}" = RESTORE ] || fail "ยกเลิก ยังไม่ได้แก้อะไร"

new_db="app_db_new_$id"
old_db="app_db_old_$id"
new=/data/.restore-new
old=/data/.restore-old

# ถ้ารอบก่อนค้างกลางทาง ไฟล์เดิมอาจยังอยู่ในนี้ ห้ามลบเอง
in_data "[ ! -e $old ]" </dev/null || fail "มี $old ค้างจากรอบก่อน ให้ตรวจก่อน"

swapped=false
up() { dc up -d --no-build --no-recreate backend </dev/null; }
on_exit() {
  code=$?
  [ "$code" -ne 0 ] || return 0
  if $swapped; then
    echo "ค้างกลางทาง backend ยังปิดอยู่ อย่าเปิดจนกว่าจะแก้" >&2
    echo "database เดิมชื่อ $old_db ไฟล์เดิมอยู่ใน $old ของ volume rustfs_data" >&2
  else
    echo "ยังไม่ได้สลับข้อมูล เปิดเว็บด้วยข้อมูลเดิม" >&2
    pg dropdb -U app_user --if-exists "$new_db" </dev/null || true
    in_data "rm -rf $new" </dev/null || true
    up || echo "เปิด backend ไม่ได้ ให้เปิดเอง" >&2
  fi
}
trap on_exit EXIT
trap 'exit 1' INT TERM HUP

dc stop backend rustfs </dev/null

# เตรียมของใหม่ไว้ข้างๆ ให้ครบก่อน ถ้าพังตรงนี้ข้อมูลเดิมยังอยู่ครบ
pg createdb -U app_user -T template0 "$new_db" </dev/null
pg pg_restore -U app_user -d "$new_db" --exit-on-error <"$dir/db.dump"
in_data "rm -rf $new; mkdir $new; tar -C $new -xf -" <"$dir/files.tar"

# สลับ database เปลี่ยนสองชื่อใน transaction เดียว ถ้าพลาดคือไม่ได้เปลี่ยนเลย
swapped=true
pg psql -X -U app_user -d postgres -q -v ON_ERROR_STOP=1 >/dev/null <<SQL || { swapped=false; fail "สลับ database ไม่ได้"; }
SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = 'app_db';
BEGIN;
ALTER DATABASE app_db RENAME TO $old_db;
ALTER DATABASE $new_db RENAME TO app_db;
COMMIT;
SQL

# สลับไฟล์ เช็กก่อนว่าของเดิมย้ายออกหมด เพราะ find ไม่แจ้งถ้า mv พลาด
in_data "mkdir $old
find /data -mindepth 1 -maxdepth 1 ! -path $new ! -path $old -exec mv {} $old/ \;
[ \$(ls -A /data | wc -l) -eq 2 ]
find $new -mindepth 1 -maxdepth 1 -exec mv {} /data/ \;
rmdir $new" </dev/null

# สลับครบแล้วค่อยลบของเดิม
in_data "rm -rf $old" </dev/null
pg dropdb -U app_user "$old_db" </dev/null

trap - EXIT
up || fail "กู้ข้อมูลครบแล้ว แต่เปิด backend ไม่ได้ ให้เปิดเอง"
echo "กู้เสร็จ เปิดเว็บเช็กใบสมัครและเอกสารแนบ"
