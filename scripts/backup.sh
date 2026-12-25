#!/usr/bin/env bash
# สำรอง database กับไฟล์แนบ เก็บไว้ที่ ~/comcamp38-backups/auto/<เวลา>
# ใช้: bash scripts/backup.sh
set -euo pipefail
umask 077 # ข้างในมีข้อมูลส่วนตัว ให้เจ้าของอ่านได้คนเดียว

KEEP=14
AUTO="$HOME/comcamp38-backups/auto"
COMPOSE="$(cd "$(dirname "$0")/.." && pwd)/docker-compose.server.yml"
DAY='[0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9]'
STAMP="$DAY-[0-9][0-9][0-9][0-9][0-9][0-9]"

dc() { docker compose -f "$COMPOSE" "$@"; }
fail() { echo "สำรองไม่สำเร็จ: $*" >&2; exit 1; }

mkdir -p "$AUTO"
chmod 700 "$AUTO"

# รันได้ทีละตัว restore.sh ใช้ล็อกเดียวกัน โปรแกรมดับแล้วล็อกหลุดเอง
exec 9>"$AUTO/.lock"
flock -n 9 || fail "มี backup หรือ restore อื่นรันอยู่"

# ของค้างจากรอบที่เครื่องดับกลางทาง
rm -rf -- "$AUTO"/$STAMP.partial

name="$(date +%Y%m%d-%H%M%S)"
tmp="$AUTO/$name.partial"
mkdir "$tmp"
trap 'rm -rf -- "$tmp"' EXIT
trap 'exit 1' INT TERM HUP

# เก็บ database ก่อนไฟล์เสมอ
# น้องอัปไฟล์ระหว่างนี้ จะได้ไฟล์เกินที่ไม่มีแถวใน database ซึ่งไม่เสียหาย
# ถ้าสลับกัน จะได้แถวที่ไม่มีไฟล์ คือเอกสารของน้องหาย
dc exec -T postgres pg_dump -U app_user -d app_db -Fc </dev/null >"$tmp/db.dump" ||
  fail "pg_dump มีปัญหา"
dc exec -T postgres pg_restore -l <"$tmp/db.dump" >/dev/null ||
  fail "อ่าน db.dump ไม่ได้"
# -l อ่านแค่สารบัญ คำสั่งนี้อ่านข้อมูลจนจบไฟล์ แต่ไม่เขียนลงที่ไหน
dc exec -T postgres pg_restore -f /dev/null <"$tmp/db.dump" ||
  fail "db.dump ไม่ครบ"

# ใช้ container rustfs-permission เพราะเป็น alpine ที่เห็น /data และมี tar
# RustFS ยังทำงานอยู่ ไฟล์อาจถูกลบระหว่างอ่าน จึงลองได้ 3 ครั้ง
for try in 1 2 3; do
  dc run --rm --no-deps -T rustfs-permission tar -C /data -cf - . \
    </dev/null >"$tmp/files.tar" && break
  [ "$try" -lt 3 ] || fail "tar ไฟล์แนบมีปัญหา"
  sleep 5
done
# ต้องเจอโฟลเดอร์ของ bucket ด้วย กันกรณีได้ volume ว่าง
tar -tf "$tmp/files.tar" | grep '^\./comcamp38/' >/dev/null ||
  fail "อ่าน files.tar ไม่ได้ หรือไม่มี bucket comcamp38"

# ครบและอ่านได้แล้วค่อยเปลี่ยนเป็นชื่อจริง
sync
mv -T "$tmp" "$AUTO/$name"
echo "สำรองเสร็จ: $AUTO/$name"

# ลบเฉพาะโฟลเดอร์ใน auto ที่ชื่อเป็นเวลา เหลือ 14 ชุดล่าสุด
done_dirs=()
for dir in "$AUTO"/$STAMP; do
  if [ -d "$dir" ] && [ ! -L "$dir" ]; then done_dirs+=("$dir"); fi
done
for ((i = 0; i < ${#done_dirs[@]} - KEEP; i++)); do
  rm -rf -- "${done_dirs[i]}" || fail "ชุดใหม่ใช้ได้ แต่ลบชุดเก่าไม่ได้: ${done_dirs[i]}"
done
