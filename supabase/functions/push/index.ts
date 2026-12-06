// Edge Function: push
// Veritabani tetikleyicisi (events INSERT) bu fonksiyonu cagirir; kullanicinin
// kayitli cihazlarina Web Push yollar. Mesaj icinde SADECE olay turu vardir.
// Disaridan cagrilamaz: x-push-secret basligi ortak sirla eslesmelidir.
import webpush from "npm:web-push@3.6.7";

const SUPA = Deno.env.get("SUPABASE_URL")!;
const KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const SECRET = Deno.env.get("PUSH_SHARED_SECRET") ?? "";
const KINDS = ["letter", "random_letter", "friend_request", "friend_accept", "test"];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

webpush.setVapidDetails(
  "mailto:noreply@example.com",
  Deno.env.get("VAPID_PUBLIC_KEY")!,
  Deno.env.get("VAPID_PRIVATE_KEY")!,
);

function same(a: string, b: string): boolean {
  if (!b || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

const rest = (path: string, init: RequestInit = {}) =>
  fetch(`${SUPA}/rest/v1/${path}`, {
    ...init,
    headers: { apikey: KEY, Authorization: `Bearer ${KEY}`, "Content-Type": "application/json", ...(init.headers ?? {}) },
  });

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("method", { status: 405 });
  if (!same(req.headers.get("x-push-secret") ?? "", SECRET)) return new Response("forbidden", { status: 403 });

  let body: { user_id?: string; kind?: string };
  try { body = await req.json(); } catch { return new Response("bad", { status: 400 }); }
  if (!body.user_id || !UUID.test(body.user_id) || !body.kind || !KINDS.includes(body.kind)) {
    return new Response("bad", { status: 400 });
  }

  const r = await rest(`push_subscriptions?user_id=eq.${body.user_id}&select=id,endpoint,p256dh,auth`);
  if (!r.ok) return new Response("db", { status: 502 });
  const subs: { id: number; endpoint: string; p256dh: string; auth: string }[] = await r.json();

  let sent = 0, removed = 0;
  await Promise.all(subs.map(async (s) => {
    try {
      await webpush.sendNotification(
        { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
        JSON.stringify({ kind: body.kind }),
        { TTL: 60 * 60 * 24, urgency: "high" },
      );
      sent++;
    } catch (e) {
      const code = (e as { statusCode?: number }).statusCode;
      if (code === 404 || code === 410) {
        await rest(`push_subscriptions?id=eq.${s.id}`, { method: "DELETE" });
        removed++;
      } else {
        console.warn("push hatasi", code);
      }
    }
  }));
  return new Response(JSON.stringify({ sent, removed }), { headers: { "Content-Type": "application/json" } });
});
