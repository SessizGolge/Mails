// ---------------------------------------------------------------
// Supabase Management API ile SQL calistirir (SQL Editor'e yapistirmadan).
//
// Kullanim (Termux):
//   node tools/supabase-sql.mjs                      -> supabase/schema.sql dosyasini calistirir
//   node tools/supabase-sql.mjs dosya.sql            -> verilen dosyayi calistirir
//   node tools/supabase-sql.mjs -q "select 1"        -> tek sorgu calistirir
//
// Gerekli: .env icinde SUPABASE_ACCESS_TOKEN=sbp_...  (Supabase > Account > Access Tokens)
// Proje kimligi js/config.js icindeki SUPABASE_URL'den okunur.
// Token GIZLIDIR: sadece .env icinde dursun (.env git'e girmez), is bitince sil.
// ---------------------------------------------------------------
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

function envVar(name) {
  if (process.env[name]) return process.env[name];
  try {
    const line = readFileSync(resolve(root, ".env"), "utf8").split(/\r?\n/)
      .find((l) => l.startsWith(name + "="));
    return line ? line.slice(name.length + 1).trim().replace(/^["']|["']$/g, "") : "";
  } catch { return ""; }
}

const token = envVar("SUPABASE_ACCESS_TOKEN");
if (!token) {
  console.error("HATA: .env icinde SUPABASE_ACCESS_TOKEN= yok.");
  process.exit(2);
}

const cfg = readFileSync(resolve(root, "js/config.js"), "utf8");
const m = cfg.match(/SUPABASE_URL:\s*"https:\/\/([a-z0-9]+)\.supabase\.co"/);
if (!m) { console.error("HATA: js/config.js icinde SUPABASE_URL bulunamadi."); process.exit(2); }
const ref = m[1];

let query;
const args = process.argv.slice(2);
if (args[0] === "-q") query = args[1] || "";
else query = readFileSync(resolve(root, args[0] || "supabase/schema.sql"), "utf8");
if (!query.trim()) { console.error("HATA: bos sorgu."); process.exit(2); }

const res = await fetch(`https://api.supabase.com/v1/projects/${ref}/database/query`, {
  method: "POST",
  headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
  body: JSON.stringify({ query })
});
const text = await res.text();
if (!res.ok) {
  console.error(`HATA ${res.status}: ${text.slice(0, 1500)}`);
  process.exit(1);
}
console.log("OK", res.status);
if (text && text !== "[]") console.log(text.slice(0, 4000));
