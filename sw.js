// ---------------------------------------------------------------
// sw.js - service worker: site kapaliyken gelen push bildirimlerini gosterir.
// Bildirimde kimlik bilgisi yoktur; sadece olay turu gelir.
// ---------------------------------------------------------------
const TEXT = {
  letter: ["Yeni bir mektubun var ✉️", "Arkadaşından bir mektup geldi."],
  random_letter: ["Rastgele bir mektup geldi 🎲", "Gelen kutunun Rastgele bölümüne bak."],
  friend_request: ["Yeni arkadaşlık isteği 👋", "Arkadaşlar sekmesinden cevaplayabilirsin."],
  friend_accept: ["Arkadaşlık kabul edildi 🎉", "Artık birbirinize mektup yazabilirsiniz."],
  test: ["Bildirimler çalışıyor 🔔", "Site kapalıyken de böyle haber alacaksın."]
};

self.addEventListener("install", function () { self.skipWaiting(); });
self.addEventListener("activate", function (e) { e.waitUntil(self.clients.claim()); });

self.addEventListener("push", function (event) {
  let kind = "letter";
  try { const d = event.data && event.data.json(); if (d && TEXT[d.kind]) kind = d.kind; } catch (e) { /* varsayilan */ }
  const t = TEXT[kind];
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(function (list) {
      // site acik ve gorunurse sayfa kendi bildirimini (toast) gosterir
      if (list.some(function (c) { return c.visibilityState === "visible" && c.focused; })) return;
      return self.registration.showNotification(t[0], {
        body: t[1], tag: "mails-" + kind, renotify: true,
        icon: "assets/icon-192.png", vibrate: [120, 60, 120]
      });
    })
  );
});

self.addEventListener("notificationclick", function (event) {
  event.notification.close();
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(function (list) {
      for (const c of list) { if ("focus" in c) return c.focus(); }
      return self.clients.openWindow("./");
    })
  );
});
