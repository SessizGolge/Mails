// ---------------------------------------------------------------
// login.js - yazarlar icin "Google ile giris yap" penceresi.
// Ayri sayfa yok: adres hep ana sayfa kalir, giris bir pencerede acilir.
// Giris sonrasi ana sayfaya donulur; index.js authors tablosuna gore
// yazar modunu acar (yazar degilse otomatik cikis yapar).
// ---------------------------------------------------------------
(function () {
  "use strict";
  const M = window.Mails;
  if (!M) return;
  const sb = M.sb;
  const modal = document.getElementById("login");
  const openers = Array.from(document.querySelectorAll("#mailbox-btn, [data-login-open]"));
  const openBtn = openers[0];
  const closeBtn = document.getElementById("login-close");
  const btn = document.getElementById("google-btn");
  const label = document.getElementById("google-label");
  if (!modal || !openBtn || !btn) return;

  let closeTimer = 0;

  function open() {
    clearTimeout(closeTimer);
    modal.hidden = false;
    requestAnimationFrame(function () { modal.classList.add("show"); });
    btn.focus({ preventScroll: true });
  }

  function close() {
    modal.classList.remove("show");
    clearTimeout(closeTimer);
    closeTimer = setTimeout(function () { modal.hidden = true; }, 220);
    openBtn.focus({ preventScroll: true });
  }

  openers.forEach(function (b) { b.addEventListener("click", open); });
  M.openLogin = open;
  M.closeLogin = close;
  closeBtn.addEventListener("click", close);
  modal.addEventListener("pointerdown", function (e) { if (e.target === modal) close(); });
  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape" && !modal.hidden) close();
  });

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
})();
