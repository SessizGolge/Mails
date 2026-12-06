// ---------------------------------------------------------------
// login.js - yazarlar icin "Google ile giris yap".
// Giris sonrasi ana sayfaya donulur; orada authors tablosuna gore
// yazar modu acilir (yazar degilse otomatik cikis yapilir).
// ---------------------------------------------------------------
(function () {
  "use strict";
  const M = window.Mails;
  if (!M) return;
  const sb = M.sb;
  const btn = document.getElementById("google-btn");
  const label = document.getElementById("google-label");

  async function alreadyAuthor() {
    if (!sb) return;
    try {
      const s = (await sb.auth.getSession()).data.session;
      if (!s) return;
      const ok = (await sb.rpc("is_author")).data === true;
      if (ok) window.location.replace(M.redirectBase());
    } catch (e) { /* giris yapmamis */ }
  }

  btn.addEventListener("click", async function () {
    if (!sb) {
      M.toast("Supabase ayarları yapılmamış (js/config.js).", "err");
      return;
    }
    btn.disabled = true;
    label.textContent = "Google'a yönlendiriliyor…";
    const r = await sb.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: M.redirectBase(), queryParams: { prompt: "select_account" } }
    });
    if (r.error) {
      console.error(r.error);
      M.toast("Giriş başlatılamadı. Tekrar dene.", "err");
      btn.disabled = false;
      label.textContent = "Google ile giriş yap";
    }
  });

  alreadyAuthor();
})();
