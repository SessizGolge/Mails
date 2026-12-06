// ---------------------------------------------------------------
// Web Push kurulumu (Supabase Management API ile). Tekrar calistirmak guvenlidir.
//   node tools/push-setup.mjs
// Yapar:
//   1) VAPID_PRIVATE_KEY / VAPID_PUBLIC_KEY / PUSH_SHARED_SECRET -> Edge Function secret'lari
//   2) supabase/functions/push/index.ts -> 'push' fonksiyonu olarak deploy
//   3) push_config tablosuna fonksiyon adresi + ortak sir
// Gerekli (.env): SUPABASE_ACCESS_TOKEN, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, PUSH_SHARED_SECRET
// ---------------------------------------------------------------
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
function envVar(name) {
  if (process.env[name]) return process.env[name];
  try {
    const line = readFileSync(resolve(root, ".env"), "utf8").split(/\r?\n/).find((l) => l.startsWith(name + "="));
    return line ? line.slice(name.length + 1).trim().replace(/^["']|["']$/g, "") : "";
  } catch { return ""; }
}
const need = (n) => { const v = envVar(n); if (!v) { console.error("HATA: .env icinde " + n + " yok."); process.exit(2); } return v; };

const token = need("SUPABASE_ACCESS_TOKEN");
const pub = need("VAPID_PUBLIC_KEY"), priv = need("VAPID_PRIVATE_KEY"), shared = need("PUSH_SHARED_SECRET");
const cfg = readFileSync(resolve(root, "js/config.js"), "utf8");
const ref = (cfg.match(/SUPABASE_URL:\s*"https:\/\/([a-z0-9]+)\.supabase\.co"/) || [])[1];
if (!ref) { console.error("HATA: js/config.js icinde SUPABASE_URL yok."); process.exit(2); }
const api = "https://api.supabase.com/v1/projects/" + ref;
const auth = { Authorization: "Bearer " + token };

async function call(label, url, init) {
  const res = await fetch(url, init);
  const text = await res.text();
  if (!res.ok) { console.error("HATA (" + label + ") " + res.status + ": " + text.slice(0, 800)); process.exit(1); }
  console.log("OK  " + label + " " + res.status);
  return text;
}

// 1) secret'lar
await call("secrets", api + "/secrets", {
  method: "POST",
  headers: { ...auth, "Content-Type": "application/json" },
  body: JSON.stringify([
    { name: "VAPID_PUBLIC_KEY", value: pub },
    { name: "VAPID_PRIVATE_KEY", value: priv },
    { name: "PUSH_SHARED_SECRET", value: shared }
  ])
});

// 2) fonksiyonu deploy et (JWT dogrulamasi kapali; kendi ortak sirrimizla korunur)
const form = new FormData();
form.append("metadata", JSON.stringify({ entrypoint_path: "index.ts", name: "push", verify_jwt: false }));
form.append("file", new Blob([readFileSync(resolve(root, "supabase/functions/push/index.ts"), "utf8")], { type: "application/typescript" }), "index.ts");
await call("deploy", api + "/functions/deploy?slug=push", { method: "POST", headers: auth, body: form });

// 3) veritabani ayari
const sql = `insert into public.push_config (key, value) values
  ('url', 'https://${ref}.supabase.co/functions/v1/push'),
  ('secret', '${shared.replace(/'/g, "''")}')
on conflict (key) do update set value = excluded.value;`;
await call("push_config", api + "/database/query", {
  method: "POST",
  headers: { ...auth, "Content-Type": "application/json" },
  body: JSON.stringify({ query: sql })
});
console.log("Hazir. Public anahtar js/config.js icindeki VAPID_PUBLIC_KEY ile ayni olmali.");
