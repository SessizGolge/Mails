#!/usr/bin/env bash
# ---------------------------------------------------------------
# .env icindeki MAILS= adreslerini Supabase 'authors' tablosuna yazar.
#
# Kullanim (Termux):   bash tools/seed-authors.sh
#
# 1) Her zaman supabase/seed_authors.sql dosyasini uretir
#    (SQL Editor'e yapistirip calistirabilirsin).
# 2) .env icinde SUPABASE_URL ve SUPABASE_SERVICE_KEY de varsa
#    adresleri dogrudan Supabase'e gonderir.
#
# UYARI: SUPABASE_SERVICE_KEY gizli anahtardir. Sadece .env icinde dursun,
#        .env zaten .gitignore'da. ASLA js/ klasorune koyma.
# ---------------------------------------------------------------
set -euo pipefail
cd "$(dirname "$0")/.."

ENV_FILE=".env"
[ -f "$ENV_FILE" ] || { echo "HATA: .env bulunamadi."; exit 1; }

get() {
  grep -E "^$1=" "$ENV_FILE" | head -n1 | cut -d= -f2- | tr -d '\r' \
    | sed -e 's/^["'\'']//' -e 's/["'\'']$//' || true
}

MAILS_RAW="$(get MAILS)"
SUPABASE_URL="$(get SUPABASE_URL)"
SERVICE_KEY="$(get SUPABASE_SERVICE_KEY)"

[ -n "$MAILS_RAW" ] || { echo "HATA: .env icinde MAILS= bos."; exit 1; }

sql_values=()
json_items=()
IFS=',' read -ra RAW_LIST <<< "$MAILS_RAW"
for raw in "${RAW_LIST[@]}"; do
  e="$(printf '%s' "$raw" | tr 'A-Z' 'a-z' | tr -d '[:space:]')"
  [ -n "$e" ] || continue
  if ! printf '%s' "$e" | grep -Eq '^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$'; then
    echo "HATA: gecersiz e-posta: $e"; exit 1
  fi
  case "$e" in
    *@example.com) echo "HATA: '$e' ornek adres. .env icindeki MAILS= degerini gercek adreslerle degistir."; exit 1;;
  esac
  sql_values+=("('$e')")
  json_items+=("{\"email\":\"$e\"}")
done

[ "${#sql_values[@]}" -gt 0 ] || { echo "HATA: gecerli e-posta yok."; exit 1; }

OUT="supabase/seed_authors.sql"
{
  echo "-- tools/seed-authors.sh tarafindan uretildi. .env > MAILS"
  echo "insert into public.authors (email) values"
  (IFS=,; echo "  ${sql_values[*]}" | sed 's/),(/),\n  (/g')
  echo "on conflict (email) do nothing;"
} > "$OUT"
echo "OK: $OUT yazildi (${#sql_values[@]} adres)."

if [ -n "$SUPABASE_URL" ] && [ -n "$SERVICE_KEY" ]; then
  if ! command -v curl >/dev/null 2>&1; then
    echo "NOT: curl yok, dogrudan gonderim atlandi. (pkg install curl)"; exit 0
  fi
  body="[$(IFS=,; echo "${json_items[*]}")]"
  RESP="$(mktemp)"
  code="$(curl -sS -o "$RESP" -w '%{http_code}' \
    -X POST "${SUPABASE_URL%/}/rest/v1/authors?on_conflict=email" \
    -H "apikey: $SERVICE_KEY" \
    -H "Authorization: Bearer $SERVICE_KEY" \
    -H "Content-Type: application/json" \
    -H "Prefer: resolution=ignore-duplicates,return=minimal" \
    -d "$body" || echo "000")"
  if [ "$code" = "201" ] || [ "$code" = "200" ] || [ "$code" = "204" ]; then
    echo "OK: adresler dogrudan Supabase'e kaydedildi (HTTP $code)."; rm -f "$RESP"
  else
    echo "HATA: Supabase HTTP $code"; cat "$RESP"; rm -f "$RESP"; echo
    echo "NOT: SQL dosyasini SQL Editor'den calistirabilirsin."; exit 1
  fi
else
  echo "NOT: SUPABASE_URL / SUPABASE_SERVICE_KEY yok. $OUT dosyasini SQL Editor'de calistir."
fi
