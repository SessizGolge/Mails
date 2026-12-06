// ---------------------------------------------------------------
// account.js - hesap tarafi:
//   * oturum acilisi, ilk giriste kullanici adi secimi (onboarding)
//   * profil ayarlari (foto, kullanici adi, Instagram/TikTok, Anonim, Bildirimler)
//   * Arkadaslar sekmesi (profil linki, istekler, liste, cikarma)
//   * profil karti (mektuptaki gonderene tiklayinca / ?ekle= linki)
//   * canli olaylar + tarayici bildirimi
// ---------------------------------------------------------------
(function () {
  "use strict";
  const M = window.Mails;
  if (!M) return;
  const sb = M.sb, el = M.el, toast = M.toast, api = M.api, S = M.state;
  const $ = function (s, r) { return (r || document).querySelector(s); };
  const body = document.body;
  const store = M.storage();
  const NAME_RE = /^[A-Za-z0-9ÇĞİÖŞÜçğıöşü_.]{3,20}$/;
  const CODE_RE = /^[0-9a-f]{12}$/;

  // ---------- Pencere yardimcilari ----------
  function openBack(node) {
    node.hidden = false;
    requestAnimationFrame(function () { node.classList.add("show"); });
  }
  function closeBack(node) {
    node.classList.remove("show");
    setTimeout(function () { node.hidden = true; }, 220);
  }
  function openModal(node) { node.classList.add("show"); body.classList.add("no-scroll"); }
  function closeModal(node) { node.classList.remove("show"); body.classList.remove("no-scroll"); }

  function socialRow(who) {
    const row = el("div", "social-row");
    [["instagram", "Instagram"], ["tiktok", "TikTok"]].forEach(function (p) {
      const url = who && who.anonymous !== true ? M.socialLink(p[0], who[p[0]]) : null;
      if (!url) return;
      const a = el("a", "social-link", p[1] + " · @" + who[p[0]]);
      a.href = url; a.target = "_blank"; a.rel = "noopener noreferrer nofollow";
      row.appendChild(a);
    });
    return row.children.length ? row : null;
  }

  function profileLink() {
    return M.redirectBase() + "?ekle=" + (S.profile ? S.profile.friend_code : "");
  }

  // =================================================================
  //  GIRIS DURUMU
  // =================================================================
  let channel = null, pollTimer = 0;

  function setProfileButton() {
    const b = $("#profile-btn");
    b.textContent = "";
    const me = S.profile || {};
    b.appendChild(M.avatarEl({ username: me.username, avatar_path: me.avatar_path, anonymous: false }, 38));
  }

  async function enterUserMode(profile) {
    S.profile = profile;
    body.classList.replace("is-guest", "is-user");
    setProfileButton();
    await Promise.all([loadFriends(), M.mailbox.refreshCounts()]);
    // okunmamis mektup hangi kutudaysa oradan ac
    const c = S.counts;
    M.mailbox.setTab(c.direct === 0 && c.random > 0 ? "random" : "direct");
    subscribe();
    clearInterval(pollTimer);
    pollTimer = setInterval(function () { M.mailbox.refreshCounts(); }, 60000);
    try {
      if (store && !store.getItem("mails_hint2")) {
        store.setItem("mails_hint2", "1");
        setTimeout(function () { toast("İpucu: bir mektuba uzun basarak seçebilir ve silebilirsin.", "ok"); }, 1500);
      }
    } catch (e) { /* yok say */ }
    handlePendingAdd();
    if (profile.notifications) enablePush();   // cihaz kaydini tazele
  }

  async function init() {
    if (!sb) return;
    swReg();
    // ?ekle=KOD : arkadaslik linki. Giris gerekebilir, bu yuzden kodu saklayip adresi temizle.
    try {
      const u = new URL(window.location.href);
      const code = u.searchParams.get("ekle");
      if (code && CODE_RE.test(code) && store) store.setItem("mails_add", code);
      if (u.searchParams.has("ekle")) {
        u.searchParams.delete("ekle");
        window.history.replaceState(null, "", u.pathname + u.search + u.hash);
      }
    } catch (e) { /* yok say */ }

    sb.auth.onAuthStateChange(function (event) {
      if (event === "SIGNED_OUT" && S.uid) window.location.reload();
    });

    let session = null;
    try { session = (await sb.auth.getSession()).data.session; } catch (e) { /* misafir */ }
    if (!session) {
      if (pendingCode() && M.openLogin) {
        $("#login-text").textContent = "Arkadaşlık davetini görmek için önce Google hesabınla giriş yap.";
        setTimeout(M.openLogin, 600);
      }
      return;
    }
    S.session = session; S.uid = session.user.id;
    const r = await api.myProfile();
    if (r.error) { console.error(r.error); toast("Profil alınamadı, sayfayı yenile.", "err"); return; }
    if (!r.data) { openOnboard(); return; }
    await enterUserMode(r.data);
  }

  async function logout() {
    try { await sb.auth.signOut(); } catch (e) { /* yok say */ }
    window.location.reload();
  }

  // =================================================================
  //  ILK GIRIS: KULLANICI ADI SECIMI
  // =================================================================
  function openOnboard() { openBack($("#onboard")); setTimeout(function () { $("#ob-name").focus({ preventScroll: true }); }, 300); }

  async function onOnboardSubmit(e) {
    e.preventDefault();
    const name = $("#ob-name").value.trim();
    if (!NAME_RE.test(name)) { toast(api.errText({ message: "username_invalid" }), "err"); return; }
    const btn = $("#ob-go");
    btn.disabled = true;
    const r = await api.claimProfile(name);
    if (r.error) {
      btn.disabled = false;
      toast(api.errText(r.error), "err");
      return;
    }
    let profile = r.data;
    if (!$("#ob-anon").checked) {
      const u = await api.updateProfile(Object.assign({}, profile, { anonymous: false }));
      if (!u.error) profile = u.data;
    }
    closeBack($("#onboard"));
    btn.disabled = false;
    toast("Hoş geldin, " + profile.username + "! ❄️", "ok");
    await enterUserMode(profile);
  }

  // =================================================================
  //  PROFIL KARTI
  // =================================================================
  const REQ_MSG = {
    requested: "Arkadaşlık isteği gönderildi ✉️",
    accepted: "Artık arkadaşsınız 🎉",
    already_friends: "Zaten arkadaşsınız.",
    already_requested: "İsteğin zaten gönderilmiş, cevap bekleniyor."
  };

  // who: {username, avatar_path, anonymous, is_friend, instagram, tiktok}
  // ctx: { letterId } veya { code, state }
  function showCard(who, ctx) {
    ctx = ctx || {};
    const box = $("#pcard-body");
    box.textContent = "";
    box.appendChild(M.avatarEl(who, 96));
    box.appendChild(el("h3", "pc-name", who.username || "Anonim"));
    const soc = socialRow(who);
    if (soc) box.appendChild(soc);

    const msg = el("p", "pc-note");
    const act = el("div", "pc-actions");
    box.append(msg, act);

    function actionBtn(label, fn) {
      const b = el("button", "btn btn-primary", label);
      b.type = "button";
      b.addEventListener("click", async function () {
        b.disabled = true;
        const r = await fn();
        if (r.error) { toast(api.errText(r.error), "err"); b.disabled = false; return; }
        toast(REQ_MSG[r.data] || "Tamam", "ok");
        closeBack($("#pcard"));
        loadFriends(); M.mailbox.refreshCounts();
        if (M.mailbox.getTab() === "friends") renderFriends();
      });
      act.appendChild(b);
    }

    if (ctx.letterId) {
      if (who.is_friend) msg.textContent = "Arkadaşsınız ✓ Arkadaşlar arasında anonimlik yoktur.";
      else {
        msg.textContent = who.anonymous
          ? "Bu kişi anonim. Arkadaş olursanız birbirinizin kimliğini görürsünüz."
          : "Bu kişiyle henüz arkadaş değilsin.";
        actionBtn("Arkadaşlık isteği gönder", function () { return api.requestFromLetter(ctx.letterId); });
      }
    } else if (ctx.code) {
      const st = ctx.state;
      if (st === "self") msg.textContent = "Bu senin kendi profilin.";
      else if (st === "friends") msg.textContent = "Arkadaşsınız ✓";
      else if (st === "pending_out") msg.textContent = "İsteğin gönderildi, cevap bekleniyor.";
      else if (st === "pending_in") {
        msg.textContent = "Bu kişi sana zaten arkadaşlık isteği göndermiş.";
        actionBtn("İsteği kabul et", function () { return api.requestByCode(ctx.code); });
      } else {
        msg.textContent = "Bu kişi sana profil linkini paylaştı.";
        actionBtn("Arkadaş ekle", function () { return api.requestByCode(ctx.code); });
      }
    }
    openBack($("#pcard"));
  }

  function pendingCode() {
    try { const c = store && store.getItem("mails_add"); return c && CODE_RE.test(c) ? c : null; } catch (e) { return null; }
  }
  async function handlePendingAdd() {
    const code = pendingCode();
    if (!code) return;
    try { store.removeItem("mails_add"); } catch (e) { /* yok say */ }
    const r = await api.lookupCode(code);
    if (r.error || !r.data) { toast("Bu arkadaşlık linki geçerli değil.", "err"); return; }
    showCard(r.data, { code: code, state: r.data.state });
  }

  // =================================================================
  //  ARKADASLAR SEKMESI
  // =================================================================
  async function loadFriends() {
    const r = await api.friends();
    if (!r.error && Array.isArray(r.data)) S.friends = r.data;
  }

  function section(title, count) {
    const h = el("h3", "fp-h", title);
    if (count != null) h.appendChild(el("span", "pill", String(count)));
    return h;
  }

  async function renderFriends() {
    const panel = $("#friends-panel");
    if (!panel.children.length) panel.appendChild(el("p", "fp-empty", "Yükleniyor…"));
    const rs = await Promise.all([api.friends(), api.requests()]);
    if (M.mailbox.getTab() !== "friends") return;
    if (rs[0].error || rs[1].error) {
      panel.textContent = "";
      panel.appendChild(el("p", "fp-empty", "Arkadaş bilgileri alınamadı."));
      return;
    }
    S.friends = rs[0].data || [];
    const reqs = rs[1].data || { incoming: [], outgoing: [] };
    S.counts.requests = reqs.incoming.length;
    M.mailbox.setBadges();

    panel.textContent = "";

    // -- profil linki
    const share = el("div", "fp-share");
    share.appendChild(el("h3", "fp-h", "Profil linkin"));
    share.appendChild(el("p", "fp-sub", "Bu linki birine gönder; açınca seni arkadaş olarak ekleyebilir."));
    const row = el("div", "fp-share-row");
    const inp = el("input", "field");
    inp.type = "text"; inp.readOnly = true; inp.value = profileLink();
    inp.setAttribute("aria-label", "Profil linkin");
    inp.addEventListener("focus", function () { inp.select(); });
    const copy = el("button", "btn", "Kopyala"); copy.type = "button";
    copy.addEventListener("click", async function () {
      try { await navigator.clipboard.writeText(inp.value); toast("Link kopyalandı ✨", "ok"); }
      catch (e) { inp.focus(); inp.select(); toast("Linki seçtim, kopyalayabilirsin.", "ok"); }
    });
    row.append(inp, copy);
    if (navigator.share) {
      const sh = el("button", "btn", "Paylaş"); sh.type = "button";
      sh.addEventListener("click", function () {
        navigator.share({ title: "Yılbaşı Mektupları", text: "Beni arkadaş olarak ekle:", url: inp.value }).catch(function () {});
      });
      row.appendChild(sh);
    }
    share.appendChild(row);
    panel.appendChild(share);

    // -- gelen istekler
    if (reqs.incoming.length) {
      panel.appendChild(section("Arkadaşlık istekleri", reqs.incoming.length));
      reqs.incoming.forEach(function (q) {
        const item = el("div", "fp-item");
        item.appendChild(M.avatarEl(q.who, 44));
        const info = el("div", "fp-info");
        info.appendChild(el("b", "", q.who.username));
        info.appendChild(el("small", "", q.via === "letter" ? "Mektup üzerinden istek gönderdi" : "Profil linkinle istek gönderdi"));
        item.appendChild(info);
        const acts = el("div", "fp-actions");
        const ok = el("button", "btn btn-primary", "Kabul"); ok.type = "button";
        const no = el("button", "btn", "Reddet"); no.type = "button";
        async function answer(accept) {
          ok.disabled = no.disabled = true;
          const r = await api.respondRequest(q.id, accept);
          if (r.error) { toast(api.errText(r.error), "err"); ok.disabled = no.disabled = false; return; }
          toast(accept ? "Arkadaş oldunuz 🎉" : "İstek reddedildi", "ok");
          renderFriends();
        }
        ok.addEventListener("click", function () { answer(true); });
        no.addEventListener("click", function () { answer(false); });
        acts.append(ok, no);
        item.appendChild(acts);
        panel.appendChild(item);
      });
    }

    // -- giden istekler
    if (reqs.outgoing.length) {
      panel.appendChild(section("Gönderdiğin istekler", reqs.outgoing.length));
      reqs.outgoing.forEach(function (q) {
        const item = el("div", "fp-item");
        item.appendChild(M.avatarEl(q.who, 44));
        const info = el("div", "fp-info");
        info.appendChild(el("b", "", q.who.username));
        info.appendChild(el("small", "", "Cevap bekleniyor"));
        item.appendChild(info);
        const acts = el("div", "fp-actions");
        const c = el("button", "btn", "İptal"); c.type = "button";
        c.addEventListener("click", async function () {
          c.disabled = true;
          const r = await api.cancelRequest(q.id);
          if (r.error) { toast(api.errText(r.error), "err"); c.disabled = false; return; }
          renderFriends();
        });
        acts.appendChild(c);
        item.appendChild(acts);
        panel.appendChild(item);
      });
    }

    // -- arkadas listesi
    panel.appendChild(section("Arkadaşların", S.friends.length));
    if (!S.friends.length) {
      panel.appendChild(el("p", "fp-empty", "Henüz arkadaşın yok. Profil linkini paylaş ya da rastgele mektuplardaki profil fotoğrafına dokunup istek gönder."));
    }
    S.friends.forEach(function (f) {
      const item = el("div", "fp-item");
      item.appendChild(M.avatarEl({ username: f.username, avatar_path: f.avatar_path, anonymous: false }, 44));
      const info = el("div", "fp-info");
      info.appendChild(el("b", "", f.username));
      const soc = socialRow(f);
      if (soc) info.appendChild(soc);
      item.appendChild(info);
      const acts = el("div", "fp-actions");
      const w = el("button", "btn btn-primary", "✉️ Yaz"); w.type = "button";
      w.addEventListener("click", function () { M.mailbox.openCompose({ friendId: f.friend_id }); });
      const rm = el("button", "btn", "Çıkar"); rm.type = "button";
      rm.addEventListener("click", async function () {
        const ok = await M.mailbox.confirmBox("Arkadaşlıktan çıkar?", f.username + " arkadaş listenden çıkarılır. Tekrar arkadaş olmak için yeniden istek göndermen gerekir.", "Çıkar");
        if (!ok) return;
        const r = await api.removeFriend(f.friend_id);
        if (r.error) { toast(api.errText(r.error), "err"); return; }
        toast("Arkadaşlıktan çıkarıldı", "ok");
        renderFriends();
      });
      acts.append(w, rm);
      item.appendChild(acts);
      panel.appendChild(item);
    });
  }

  // =================================================================
  //  PROFIL AYARLARI
  // =================================================================
  let avatarBlob = null, avatarCleared = false, avatarPreview = null;

  function renderPfAvatar() {
    const slot = $("#pf-avatar-slot");
    slot.textContent = "";
    const me = S.profile || {};
    if (avatarPreview) {
      const a = el("span", "avatar has-img");
      a.style.setProperty("--sz", "84px");
      const img = document.createElement("img");
      img.alt = ""; img.src = avatarPreview;
      a.appendChild(img);
      slot.appendChild(a);
    } else {
      slot.appendChild(M.avatarEl({
        username: $("#pf-name").value || me.username,
        avatar_path: avatarCleared ? null : me.avatar_path,
        anonymous: false
      }, 84));
    }
  }

  function openProfile() {
    const me = S.profile || {};
    avatarBlob = null; avatarCleared = false;
    if (avatarPreview) { URL.revokeObjectURL(avatarPreview); avatarPreview = null; }
    $("#pf-name").value = me.username || "";
    $("#pf-ig").value = me.instagram || "";
    $("#pf-tt").value = me.tiktok || "";
    $("#pf-anon").checked = !!me.anonymous;
    $("#pf-notif").checked = !!me.notifications && "Notification" in window && Notification.permission === "granted";
    $("#pf-test").hidden = !me.notifications;
    renderPfAvatar();
    openModal($("#profile"));
  }
  function closeProfile() { closeModal($("#profile")); }

  // Secilen fotografi 256x256 kare JPEG'e kucultur (kirpar).
  function resizeImage(file) {
    return new Promise(function (resolve, reject) {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = function () {
        try {
          const side = Math.min(img.naturalWidth, img.naturalHeight);
          const sx = (img.naturalWidth - side) / 2, sy = (img.naturalHeight - side) / 2;
          const cv = document.createElement("canvas");
          cv.width = cv.height = 256;
          cv.getContext("2d").drawImage(img, sx, sy, side, side, 0, 0, 256, 256);
          cv.toBlob(function (b) { URL.revokeObjectURL(url); b ? resolve(b) : reject(new Error("blob")); }, "image/jpeg", 0.86);
        } catch (e) { URL.revokeObjectURL(url); reject(e); }
      };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error("img")); };
      img.src = url;
    });
  }

  async function onPickFile() {
    const f = this.files && this.files[0];
    this.value = "";
    if (!f) return;
    if (!/^image\/(jpeg|png|webp)$/.test(f.type) || f.size > 8 * 1024 * 1024) {
      toast("JPG, PNG veya WebP seç (en fazla 8 MB).", "err");
      return;
    }
    try {
      avatarBlob = await resizeImage(f);
      avatarCleared = false;
      if (avatarPreview) URL.revokeObjectURL(avatarPreview);
      avatarPreview = URL.createObjectURL(avatarBlob);
      renderPfAvatar();
    } catch (e) { toast("Fotoğraf okunamadı.", "err"); }
  }

  // =================================================================
  //  WEB PUSH (site kapaliyken bildirim)
  // =================================================================
  function pushSupported() {
    return "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
  }
  function b64ToU8(b64) {
    const pad = "=".repeat((4 - (b64.length % 4)) % 4);
    const raw = atob((b64 + pad).replace(/-/g, "+").replace(/_/g, "/"));
    const out = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
    return out;
  }
  function b64url(buf) {
    let s = "";
    new Uint8Array(buf).forEach(function (b) { s += String.fromCharCode(b); });
    return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }
  async function swReg() {
    if (!("serviceWorker" in navigator)) return null;
    try { return await navigator.serviceWorker.register("sw.js"); } catch (e) { return null; }
  }
  // Tarayicida abone ol ve aboneligi sunucuya kaydet.
  async function enablePush() {
    const key = (window.APP_CONFIG || {}).VAPID_PUBLIC_KEY;
    if (!pushSupported() || !key || Notification.permission !== "granted") return false;
    try {
      const reg = await swReg();
      if (!reg) return false;
      await navigator.serviceWorker.ready;
      let sub = await reg.pushManager.getSubscription();
      if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToU8(key) });
      const j = sub.toJSON ? sub.toJSON() : {};
      const k = j.keys || { p256dh: b64url(sub.getKey("p256dh")), auth: b64url(sub.getKey("auth")) };
      const r = await api.savePush(sub.endpoint, k.p256dh, k.auth);
      if (r.error) { console.warn(r.error); return false; }
      S.pushOn = true;
      return true;
    } catch (e) { console.warn("push abonelik", e); return false; }
  }
  async function disablePush() {
    S.pushOn = false;
    if (!pushSupported()) return;
    try {
      const reg = await navigator.serviceWorker.getRegistration();
      const sub = reg && await reg.pushManager.getSubscription();
      if (sub) { const ep = sub.endpoint; await sub.unsubscribe(); api.removePush(ep); }
    } catch (e) { /* yok say */ }
  }

  async function onNotifToggle() {
    if (!this.checked) return;
    if (!pushSupported()) {
      this.checked = false;
      toast("Bu tarayıcı kapalıyken bildirimi desteklemiyor. iPhone'da siteyi önce Ana Ekrana ekle.", "err");
      return;
    }
    let perm = Notification.permission;
    if (perm === "default") {
      try { perm = await Notification.requestPermission(); } catch (e) { perm = "denied"; }
    }
    if (perm !== "granted") {
      this.checked = false;
      toast("Bildirim izni verilmedi. Tarayıcı ayarlarından izin vermelisin.", "err");
    }
  }

  async function onProfileSave(e) {
    e.preventDefault();
    const me = S.profile || {};
    const name = $("#pf-name").value.trim();
    const ig = $("#pf-ig").value.trim().replace(/^@/, "");
    const tt = $("#pf-tt").value.trim().replace(/^@/, "");
    if (!NAME_RE.test(name)) { toast(api.errText({ message: "username_invalid" }), "err"); return; }
    if (ig && !M.HANDLE_RE.test(ig)) { toast("Instagram kullanıcı adı geçersiz (harf, rakam, _ ve . olabilir).", "err"); return; }
    if (tt && !M.HANDLE_RE.test(tt)) { toast("TikTok kullanıcı adı geçersiz (harf, rakam, _ ve . olabilir).", "err"); return; }

    const btn = $("#pf-save");
    btn.disabled = true;
    let path = avatarCleared ? "" : (me.avatar_path || "");
    let uploaded = null;
    if (avatarBlob) {
      uploaded = S.uid + "/avatar-" + Date.now() + ".jpg";
      const up = await sb.storage.from("avatars").upload(uploaded, avatarBlob, { contentType: "image/jpeg", cacheControl: "31536000", upsert: false });
      if (up.error) {
        console.error(up.error);
        toast("Fotoğraf yüklenemedi, tekrar dene.", "err");
        btn.disabled = false;
        return;
      }
      path = uploaded;
    }
    const r = await api.updateProfile({
      username: name, avatar_path: path, instagram: ig, tiktok: tt,
      anonymous: $("#pf-anon").checked, notifications: $("#pf-notif").checked
    });
    btn.disabled = false;
    if (r.error) {
      if (uploaded) sb.storage.from("avatars").remove([uploaded]).catch(function () {});
      toast(api.errText(r.error), "err");
      return;
    }
    const old = me.avatar_path;
    S.profile = r.data;
    if (old && old !== r.data.avatar_path) sb.storage.from("avatars").remove([old]).catch(function () {});
    setProfileButton();
    closeProfile();
    if (r.data.notifications) {
      const ok = await enablePush();
      toast(ok ? "Profilin kaydedildi, bildirimler açık ✨" : "Profil kaydedildi ama bildirim kurulamadı.", ok ? "ok" : "err");
    } else {
      disablePush();
      toast("Profilin kaydedildi ✨", "ok");
    }
  }

  // =================================================================
  //  CANLI OLAYLAR + BILDIRIM
  // =================================================================
  const EVENT_TEXT = {
    letter: ["Yeni bir mektubun var ✉️", "Arkadaşından bir mektup geldi."],
    random_letter: ["Rastgele bir mektup geldi 🎲", "Gelen kutunun Rastgele bölümüne bak."],
    friend_request: ["Yeni arkadaşlık isteği 👋", "Arkadaşlar sekmesinden cevaplayabilirsin."],
    friend_accept: ["Arkadaşlık kabul edildi 🎉", "Artık birbirinize mektup yazabilirsiniz."],
    test: ["Bildirimler çalışıyor 🔔", "Site kapalıyken de böyle haber alacaksın."]
  };

  function systemNotify(kind) {
    const t = EVENT_TEXT[kind];
    if (!t || !S.profile || !S.profile.notifications || S.pushOn) return;
    if (!("Notification" in window) || Notification.permission !== "granted" || !document.hidden) return;
    try {
      const n = new Notification(t[0], { body: t[1], tag: "mails-" + kind });
      n.onclick = function () { window.focus(); n.close(); };
    } catch (e) { /* bazi mobil tarayicilar yalniz service worker ile destekler */ }
  }

  function onEvent(kind, row) {
    const t = EVENT_TEXT[kind];
    if (t && !document.hidden) toast(t[0], "ok");
    systemNotify(kind);
    M.mailbox.onEvent(kind, row);
    if (kind === "friend_request" || kind === "friend_accept") {
      loadFriends();
      if (M.mailbox.getTab() === "friends") renderFriends();
    }
  }

  function subscribe() {
    if (channel || !S.uid) return;
    try {
      channel = sb.channel("events-" + S.uid).on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "events", filter: "user_id=eq." + S.uid },
        function (payload) { onEvent(payload.new && payload.new.kind, payload.new); }
      ).subscribe();
    } catch (e) { console.warn("canli olaylar kapali", e); }
  }

  // Telefonda sekme arka plana inince canli baglanti kopabilir: gorunur olunca kontrol et, kopmussa yeniden kur.
  function wake() {
    if (document.hidden || !S.uid || !S.profile) return;
    M.mailbox.refreshCounts();
    if (channel && channel.state === "joined") return;
    if (channel) { const old = channel; channel = null; try { sb.removeChannel(old); } catch (e) { /* yok say */ } }
    subscribe();
    M.mailbox.reload();      // kopukken kacan mektuplar/silmeler listeye yansisin
  }
  document.addEventListener("visibilitychange", wake);
  window.addEventListener("online", wake);
  window.addEventListener("pageshow", wake);

  // =================================================================
  //  BASLAT
  // =================================================================
  M.account = { showCard: showCard, renderFriends: renderFriends, logout: logout };

  $("#logout-btn").addEventListener("click", logout);
  $("#ob-logout").addEventListener("click", logout);
  $("#onboard-form").addEventListener("submit", onOnboardSubmit);
  $("#profile-btn").addEventListener("click", openProfile);
  $("#profile-x").addEventListener("click", closeProfile);
  $("#profile").addEventListener("pointerdown", function (e) { if (e.target === this) closeProfile(); });
  $("#profile-form").addEventListener("submit", onProfileSave);
  $("#pf-pick").addEventListener("click", function () { $("#pf-file").click(); });
  $("#pf-file").addEventListener("change", onPickFile);
  $("#pf-clear").addEventListener("click", function () {
    avatarBlob = null; avatarCleared = true;
    if (avatarPreview) { URL.revokeObjectURL(avatarPreview); avatarPreview = null; }
    renderPfAvatar();
  });
  $("#pf-name").addEventListener("input", function () { if (!avatarPreview) renderPfAvatar(); });
  $("#pf-notif").addEventListener("change", onNotifToggle);
  $("#pf-test").addEventListener("click", async function () {
    const b = this;
    b.disabled = true;
    const ok = await enablePush();
    if (!ok) { toast("Bu cihazda bildirim kurulamadı. Tarayıcı bildirim iznini kontrol et.", "err"); b.disabled = false; return; }
    toast("5 saniye içinde gelecek. Siteyi hemen kapat ya da arka plana at.", "ok");
    setTimeout(async function () {
      const r = await api.testPush();
      if (r.error) toast(api.errText(r.error), "err");
      b.disabled = false;
    }, 5000);
  });
  $("#pcard-x").addEventListener("click", function () { closeBack($("#pcard")); });
  $("#pcard").addEventListener("pointerdown", function (e) { if (e.target === this) closeBack($("#pcard")); });
  document.addEventListener("keydown", function (e) {
    if (e.key !== "Escape") return;
    if (!$("#pcard").hidden) closeBack($("#pcard"));
    else if ($("#profile").classList.contains("show")) closeProfile();
  });

  init();
})();
