// ---------------------------------------------------------------
// index.js - ana sayfa: mektup yazma + gonderme animasyonu,
// yazar modu (Google ile giris yapmis yazarlar): mektup kutusu,
// zarf hover animasyonu, mektup acma animasyonu, canli yeni mektup.
// ---------------------------------------------------------------
(function () {
  "use strict";
  const M = window.Mails;
  if (!M) return;
  const C = M.C, sb = M.sb, el = M.el, sleep = M.sleep, anim = M.anim, toast = M.toast;
  const $ = function (s, r) { return (r || document).querySelector(s); };
  const body = document.body;
  const store = M.storage();

  // ---------- okunmamis mektup takibi (sadece bu cihazda) ----------
  const seen = (function () {
    try { return new Set(JSON.parse(store.getItem("mails_seen") || "[]")); } catch (e) { return new Set(); }
  })();
  function saveSeen() {
    try { store.setItem("mails_seen", JSON.stringify(Array.from(seen).slice(-500))); } catch (e) { /* yok say */ }
  }

  // ---------- Wattpad linkleri ----------
  document.querySelectorAll("[data-wattpad]").forEach(function (a) { a.href = C.WATTPAD_URL || "#"; });

  // ---------- Sayac: "N kisi mektup yazdi" ----------
  let shownCount = 0;
  function setCount(n) {
    const from = shownCount; shownCount = n;
    const t0 = performance.now(), dur = M.RM ? 1 : 900;
    (function step(now) {
      const k = Math.min(1, (now - t0) / dur);
      const v = Math.round(from + (n - from) * (1 - Math.pow(1 - k, 3)));
      document.querySelectorAll("[data-count]").forEach(function (e) { e.textContent = v; });
      if (k < 1) requestAnimationFrame(step);
    })(t0);
  }
  async function refreshCount() {
    const n = await M.fetchCount();
    if (typeof n === "number") setCount(n);
  }

  // =================================================================
  //  MEKTUP YAZMA
  // =================================================================
  const style = Object.assign({}, M.DEFAULT_STYLE);
  let composeOpen = false, sending = false;

  function makeGroup(id, prop, keys, decorate) {
    const box = $("#" + id);
    box.dataset.prop = prop;
    box.textContent = "";
    keys.forEach(function (k) {
      const b = el("button", "opt");
      b.type = "button";
      b.setAttribute("role", "radio");
      b.dataset.key = k;
      decorate(b, k);
      b.addEventListener("click", function () { style[prop] = k; syncOptions(); renderPreview(); });
      box.appendChild(b);
    });
  }
  function syncOptions() {
    document.querySelectorAll(".opts[data-prop]").forEach(function (box) {
      const prop = box.dataset.prop;
      box.querySelectorAll(".opt").forEach(function (b) {
        b.setAttribute("aria-checked", b.dataset.key === style[prop] ? "true" : "false");
      });
    });
  }
  function buildOptions() {
    makeGroup("o-paper", "paper", Object.keys(M.PAPERS), function (b, k) {
      const P = M.PAPERS[k];
      b.classList.add("opt-paper"); b.title = P.label; b.setAttribute("aria-label", P.label);
      b.style.background = "linear-gradient(135deg," + P.paper + "," + P.paper2 + ")";
    });
    makeGroup("o-ink", "ink", Object.keys(M.INKS), function (b, k) {
      const I = M.INKS[k];
      b.classList.add("opt-ink"); b.title = I.label; b.setAttribute("aria-label", I.label);
      b.style.background = I.color || "conic-gradient(#a3202e,#1f6b3a,#1d3f8f,#241c15,#a3202e)";
    });
    makeGroup("o-font", "font", Object.keys(M.FONTS), function (b, k) {
      const F = M.FONTS[k];
      b.classList.add("opt-font"); b.title = F.label; b.setAttribute("aria-label", F.label);
      b.textContent = "Aa"; b.style.fontFamily = F.css;
    });
    makeGroup("o-stamp", "stamp", M.STAMPS, function (b, k) {
      b.classList.add("opt-stamp"); b.textContent = k; b.setAttribute("aria-label", "Mühür " + k);
    });
    makeGroup("o-border", "border", Object.keys(M.BORDERS), function (b, k) {
      b.classList.add("opt-text"); b.textContent = M.BORDERS[k];
    });
    syncOptions();
  }

  function renderPreview() {
    const name = $("#f-name").value.trim(), msg = $("#f-msg").value;
    const paper = M.buildPaper({
      sender_name: name || "Adın",
      message: msg.trim() ? msg : "Mektubun burada görünecek…",
      created_at: new Date().toISOString(),
      style: Object.assign({}, style)
    });
    if (!name) paper.querySelector(".paper-from").classList.add("ph");
    if (!msg.trim()) paper.querySelector(".paper-body").classList.add("ph");
    const slot = $("#preview-slot");
    slot.textContent = "";
    slot.appendChild(paper);
  }

  function openCompose() {
    composeOpen = true;
    $("#compose").classList.add("show");
    body.classList.add("no-scroll");
    renderPreview();
    setTimeout(function () { $("#f-name").focus({ preventScroll: true }); }, 380);
  }
  function closeCompose() {
    if (sending) return;
    composeOpen = false;
    $("#compose").classList.remove("show");
    if (!reader) body.classList.remove("no-scroll");
  }
  function shake(node) {
    anim(node, [
      { transform: "translateX(0)" }, { transform: "translateX(-8px)" }, { transform: "translateX(8px)" },
      { transform: "translateX(-5px)" }, { transform: "translateX(0)" }
    ], { duration: 360 });
  }

  // ---------- Gonderme animasyonu ----------
  // Kagit zarfin icine kayar -> kapak kapanir -> muhur basilir -> zarf ucar.
  async function runSendAnimation(letter, work) {
    const panel = $("#compose-panel");
    const stage = el("div", "send-stage");
    const wrap = el("div", "send-env");
    const env = M.buildEnvelope(letter, { label: false });
    env.classList.add("open", "no-mini");
    wrap.appendChild(env); stage.appendChild(wrap);
    body.appendChild(stage);
    body.classList.add("fx-top");

    const workP = work();                       // kaydetme animasyonla paralel baslar
    panel.classList.add("sending");
    requestAnimationFrame(function () { stage.classList.add("show"); });

    await anim(wrap, [
      { transform: "translateY(150px) scale(0.8)", opacity: 0 },
      { transform: "none", opacity: 1 }
    ], { duration: 560, easing: "cubic-bezier(0.2,0.9,0.3,1.1)" });

    // kagidi zarfin icine yerlestir (zarfin on yuzunun arkasina girer)
    const ew = env.offsetWidth;
    const pw = Math.min(Math.max(ew * 1.35, 260), 420);
    const paper = M.buildPaper(letter);
    paper.classList.add("insert");
    paper.style.width = pw + "px";
    paper.style.height = Math.round(pw * 0.6) + "px";
    const s = (ew * 0.84) / pw;
    env.insertBefore(paper, env.querySelector(".env-front"));
    await anim(paper, [
      { transform: "translate(-50%,-150%) scale(1)" },
      { transform: "translate(-50%,-28%) scale(" + (s * 1.06) + ")", offset: 0.62 },
      { transform: "translate(-50%,0%) scale(" + s + ")" }
    ], { duration: 900, easing: "cubic-bezier(0.45,0,0.25,1)" });

    env.classList.remove("open");               // kapak kapanir, muhur belirir
    await sleep(700);
    const r0 = wrap.getBoundingClientRect();
    if (window.Snow) window.Snow.burst(r0.left + r0.width / 2, r0.top + r0.height * 0.6, 26);

    const res = await workP;
    if (!res.ok) {
      stage.classList.remove("show");
      await sleep(350);
      stage.remove(); body.classList.remove("fx-top");
      panel.classList.remove("sending");
      return res;
    }

    const iv = setInterval(function () {
      const r = wrap.getBoundingClientRect();
      if (window.Snow) window.Snow.burst(r.left + r.width / 2, r.top + r.height / 2, 4);
    }, 70);
    await anim(wrap, [
      { transform: "none", opacity: 1 },
      { transform: "translateY(10px) scale(1.06) rotate(-3deg)", opacity: 1, offset: 0.18 },
      { transform: "translate(" + Math.round(window.innerWidth * 0.3) + "px," + (-Math.round(window.innerHeight * 0.95)) + "px) scale(0.3) rotate(16deg)", opacity: 0 }
    ], { duration: 1200, easing: "cubic-bezier(0.5,0.05,0.7,0.45)" });
    clearInterval(iv);
    stage.classList.remove("show");
    await sleep(350);
    stage.remove(); body.classList.remove("fx-top");
    return res;
  }

  async function onSubmit(e) {
    e.preventDefault();
    if (sending) return;
    const name = $("#f-name").value.trim(), msg = $("#f-msg").value.trim();
    if (!name) { shake($("#f-name")); toast("Bir isim yazmalısın.", "err"); return; }
    if (!msg) { shake($("#f-msg")); toast("Mektubun boş olamaz.", "err"); return; }
    let last = 0;
    try { last = Number(store.getItem("mails_last") || 0); } catch (err) { /* yok say */ }
    if (Date.now() - last < 15000) { toast("Biraz bekle, az önce bir mektup gönderdin ✉️", "err"); return; }

    const letter = {
      sender_name: name.slice(0, C.MAX_NAME || 40),
      message: msg.slice(0, C.MAX_MESSAGE || 2000),
      created_at: new Date().toISOString(),
      style: Object.assign({}, style)
    };
    const honey = $("#f-hp").value;
    const work = async function () {
      if (honey) return { ok: true, fake: true };
      if (!sb) return { ok: true, demo: true };
      const r = await sb.from("letters").insert({ sender_name: letter.sender_name, message: letter.message, style: letter.style });
      return r.error ? { ok: false, error: r.error } : { ok: true };
    };

    sending = true; $("#send-btn").disabled = true;
    let res;
    try { res = await runSendAnimation(letter, work); } catch (err) { res = { ok: false, error: err }; }
    sending = false; $("#send-btn").disabled = false;

    if (!res.ok) {
      console.error(res.error);
      toast("Mektup gönderilemedi, tekrar dene.", "err");
      return;
    }
    try { store.setItem("mails_last", String(Date.now())); } catch (err) { /* yok say */ }
    $("#f-msg").value = ""; $("#f-count").textContent = "0 / " + (C.MAX_MESSAGE || 2000);
    closeCompose();
    setTimeout(function () { $("#compose-panel").classList.remove("sending"); }, 450);
    if (res.demo) toast("Demo: Supabase ayarlanmadığı için mektup kaydedilmedi.", "ok");
    else toast("Mektubun yola çıktı ✨", "ok");
    if (sb && !res.fake) { setCount(shownCount + 1); setTimeout(refreshCount, 1500); }
  }

  // =================================================================
  //  YAZAR MODU
  // =================================================================
  let letters = [], reader = null, channel = null;

  // ---------- Secim modu (uzun bas -> coklu sec -> sil) ----------
  let selecting = false, suppressClick = false;
  const selected = new Set();

  function updateSelBar() {
    $("#sel-count").textContent = selected.size + " seçili";
    $("#sel-del").disabled = selected.size === 0;
    $("#sel-all").textContent = (letters.length && selected.size === letters.length) ? "Seçimi kaldır" : "Tümünü seç";
  }
  function enterSelect() {
    selecting = true; selected.clear();
    $("#mailbox").classList.add("selecting");
    $("#sel-bar").hidden = false;
    updateSelBar();
  }
  function exitSelect() {
    selecting = false; selected.clear();
    $("#mailbox").classList.remove("selecting");
    $("#sel-bar").hidden = true;
    document.querySelectorAll("#letter-grid .card.selected").forEach(function (c) {
      c.classList.remove("selected"); c.setAttribute("aria-pressed", "false");
    });
  }
  function toggleSelect(id, card, force) {
    const on = force != null ? force : !selected.has(id);
    if (on) selected.add(id); else selected.delete(id);
    card.classList.toggle("selected", on);
    card.setAttribute("aria-pressed", on ? "true" : "false");
    if (selecting && selected.size === 0) { exitSelect(); return; }
    updateSelBar();
  }
  function selectAllToggle() {
    const cards = Array.from(document.querySelectorAll("#letter-grid .card"));
    const all = cards.length > 0 && selected.size === cards.length;
    if (all) { exitSelect(); return; }
    cards.forEach(function (c) { toggleSelect(c.dataset.id, c, true); });
  }

  // Uzun basma: ~0.5 sn basili tutunca secim modu acilir (kaydirirsan iptal olur).
  function attachPress(card, id) {
    let timer = null, sx = 0, sy = 0;
    function cancel() { if (timer) { clearTimeout(timer); timer = null; } }
    card.addEventListener("pointerdown", function (e) {
      if (e.button != null && e.button !== 0) return;
      sx = e.clientX; sy = e.clientY; cancel();
      timer = setTimeout(function () {
        timer = null; suppressClick = true;
        if (!selecting) enterSelect();
        toggleSelect(id, card, true);
        try { if (navigator.vibrate) navigator.vibrate(18); } catch (err) { /* yok say */ }
      }, 500);
    });
    card.addEventListener("pointermove", function (e) {
      if (timer && Math.hypot(e.clientX - sx, e.clientY - sy) > 10) cancel();
    });
    card.addEventListener("pointerup", function () {
      cancel();
      if (suppressClick) setTimeout(function () { suppressClick = false; }, 350);
    });
    card.addEventListener("pointercancel", function () { cancel(); suppressClick = false; });
    card.addEventListener("pointerleave", cancel);
    card.addEventListener("contextmenu", function (e) { e.preventDefault(); });
  }

  // Sayfa icinde onay penceresi (confirm() yerine; mobilde engellenmez)
  function confirmBox(title, text, okLabel) {
    return new Promise(function (resolve) {
      const back = el("div", "confirm-back");
      back.setAttribute("role", "alertdialog");
      back.setAttribute("aria-modal", "true");
      const box = el("div", "confirm-box");
      box.appendChild(el("h3", "", title));
      box.appendChild(el("p", "", text));
      const row = el("div", "confirm-row");
      const no = el("button", "btn", "Vazgeç"); no.type = "button";
      const yes = el("button", "btn btn-danger", okLabel); yes.type = "button";
      row.append(no, yes); box.appendChild(row); back.appendChild(box);
      function done(v) { document.removeEventListener("keydown", onKey, true); back.remove(); resolve(v); }
      function onKey(e) { if (e.key === "Escape") { e.stopPropagation(); done(false); } }
      no.addEventListener("click", function () { done(false); });
      yes.addEventListener("click", function () { done(true); });
      back.addEventListener("pointerdown", function (e) { if (e.target === back) done(false); });
      document.addEventListener("keydown", onKey, true);
      body.appendChild(back);
      requestAnimationFrame(function () { back.classList.add("show"); });
      no.focus();
    });
  }

  async function deleteSelected() {
    const ids = Array.from(selected);
    if (!ids.length || !sb) return;
    const ok = await confirmBox(
      ids.length === 1 ? "Mektup silinsin mi?" : ids.length + " mektup silinsin mi?",
      "Seçilen mektuplar kalıcı olarak silinir. Bu işlem geri alınamaz.",
      "Sil"
    );
    if (!ok) return;
    $("#sel-del").disabled = true;
    let r;
    try { r = await sb.from("letters").delete().in("id", ids).select("id"); }
    catch (err) { r = { error: err }; }
    if (r.error) {
      console.error(r.error);
      toast("Silinemedi, tekrar dene.", "err");
      updateSelBar();
      return;
    }
    const gone = new Set((r.data || []).map(function (x) { return x.id; }));
    if (gone.size === 0) {
      toast("Silme yetkisi yok. Supabase'de schema.sql güncel mi?", "err");
      updateSelBar();
      return;
    }
    // kartlari animasyonla kaldir
    const removing = Array.from(document.querySelectorAll("#letter-grid .card")).filter(function (c) { return gone.has(c.dataset.id); });
    await Promise.all(removing.map(function (c) {
      return anim(c, [{ opacity: 1, transform: "scale(1)" }, { opacity: 0, transform: "scale(0.85)" }], { duration: 260 })
        .then(function () { c.remove(); });
    }));
    letters = letters.filter(function (l) { return !gone.has(l.id); });
    exitSelect();
    $("#mail-total").textContent = String(letters.length);
    if (!letters.length) {
      const grid = $("#letter-grid");
      grid.textContent = "";
      grid.appendChild(emptyBox("❄️", "Henüz mektup yok. Kar yağmaya devam ediyor…"));
    }
    toast(gone.size === ids.length ? gone.size + " mektup silindi" : gone.size + " / " + ids.length + " mektup silinebildi", gone.size === ids.length ? "ok" : "err");
    refreshCount();
  }

  function markSeen(id, card) {
    seen.add(id); saveSeen();
    const d = card && card.querySelector(".new-dot");
    if (d) d.remove();
  }

  function makeCard(letter, i, fresh) {
    const card = el("div", "card" + (fresh ? " fresh" : ""));
    card.tabIndex = 0;
    card.setAttribute("role", "button");
    card.setAttribute("aria-label", letter.sender_name + " mektubunu aç");
    card.style.setProperty("--i", String(Math.min(i, 14)));
    card.dataset.id = letter.id;
    card.setAttribute("aria-pressed", "false");
    card.appendChild(el("span", "sel-check", "✓"));
    card.appendChild(M.buildEnvelope(letter));
    if (!seen.has(letter.id)) card.appendChild(el("span", "new-dot"));
    function activate() {
      if (selecting) toggleSelect(letter.id, card);
      else openReader(letter, card);
    }
    card.addEventListener("click", function (e) {
      if (suppressClick) { suppressClick = false; e.preventDefault(); return; }
      activate();
    });
    card.addEventListener("keydown", function (e) {
      if (e.key === "Enter" || e.key === " ") { e.preventDefault(); activate(); }
    });
    attachPress(card, letter.id);
    return card;
  }

  function emptyBox(emoji, text) {
    const b = el("div", "mail-empty");
    b.appendChild(el("span", "big", emoji));
    b.appendChild(el("span", "", text));
    return b;
  }

  function renderLetters() {
    if (selecting) exitSelect();
    const grid = $("#letter-grid");
    grid.textContent = "";
    $("#mail-total").textContent = String(letters.length);
    if (!letters.length) {
      grid.appendChild(emptyBox("❄️", "Henüz mektup yok. Kar yağmaya devam ediyor…"));
      return;
    }
    letters.forEach(function (l, i) { grid.appendChild(makeCard(l, i, false)); });
  }

  async function loadLetters() {
    const grid = $("#letter-grid");
    grid.textContent = "";
    grid.appendChild(emptyBox("✉️", "Mektuplar getiriliyor…"));
    const r = await sb.from("letters")
      .select("id,sender_name,message,style,created_at")
      .order("created_at", { ascending: false }).limit(300);
    if (r.error) {
      console.error(r.error);
      grid.textContent = "";
      grid.appendChild(emptyBox("⚠️", "Mektuplar alınamadı."));
      return;
    }
    letters = r.data || [];
    renderLetters();
  }

  function subscribe() {
    try {
      channel = sb.channel("letters-live").on(
        "postgres_changes", { event: "INSERT", schema: "public", table: "letters" },
        function (payload) {
          const l = payload.new;
          if (!l || letters.some(function (x) { return x.id === l.id; })) return;
          letters.unshift(l);
          const grid = $("#letter-grid");
          const empty = grid.querySelector(".mail-empty");
          if (empty) empty.remove();
          grid.insertBefore(makeCard(l, 0, true), grid.firstChild);
          $("#mail-total").textContent = String(letters.length);
          toast("Yeni bir mektup geldi ✉️", "ok");
          refreshCount();
        }
      ).subscribe();
    } catch (e) { console.warn("realtime kapali", e); }
  }

  // ---------- Mektup acma: zarf merkeze gelir, kapak acilir, kagit cikar ----------
  async function openReader(letter, card) {
    if (reader) return;
    const overlay = el("div", "reader");
    overlay.setAttribute("role", "dialog");
    overlay.setAttribute("aria-modal", "true");
    overlay.setAttribute("aria-label", letter.sender_name + " mektubu");
    const envWrap = el("div", "reader-env");
    const env = M.buildEnvelope(letter, { label: false });
    envWrap.appendChild(env);
    const paper = M.buildPaper(letter);
    paper.classList.add("reader-paper");
    paper.tabIndex = -1;
    const closeBtn = el("button", "reader-close", "✕");
    closeBtn.type = "button"; closeBtn.setAttribute("aria-label", "Kapat");
    overlay.append(envWrap, paper, closeBtn);
    body.appendChild(overlay);
    body.classList.add("no-scroll");

    const st = { overlay: overlay, envWrap: envWrap, env: env, paper: paper, card: card, closing: false, ready: false };
    reader = st;
    markSeen(letter.id, card);
    overlay.addEventListener("pointerdown", function (e) { if (e.target === overlay) closeReader(); });
    closeBtn.addEventListener("click", closeReader);
    requestAnimationFrame(function () { overlay.classList.add("show"); });

    // 1) zarf kartin yerinden merkeze ucar (FLIP)
    const cardEnv = card.querySelector(".env");
    const a = cardEnv.getBoundingClientRect(), b = env.getBoundingClientRect();
    const dx = a.left + a.width / 2 - (b.left + b.width / 2);
    const dy = a.top + a.height / 2 - (b.top + b.height / 2);
    card.style.visibility = "hidden";
    await anim(envWrap, [
      { transform: "translate(" + dx + "px," + dy + "px) scale(" + (a.width / b.width) + ")" },
      { transform: "none" }
    ], { duration: 500, easing: "cubic-bezier(0.2,0.9,0.25,1.05)" });

    // 2) kapak acilir, kucuk kagit yukari cikar
    env.classList.add("open");
    await sleep(560);

    // 3) kagit buyuyerek okunur hale gelir, zarf asagi kayip kaybolur
    const mp = env.querySelector(".env-paper").getBoundingClientRect();
    const pr = paper.getBoundingClientRect();
    const px = mp.left + mp.width / 2 - (pr.left + pr.width / 2);
    const py = mp.top + mp.height / 2 - (pr.top + pr.height / 2);
    await Promise.all([
      anim(paper, [
        { opacity: 0, transform: "translate(-50%,-50%) translate(" + px + "px," + py + "px) scale(" + (mp.width / pr.width) + ")" },
        { opacity: 1, transform: "translate(-50%,-50%)" }
      ], { duration: 640, easing: "cubic-bezier(0.2,0.9,0.25,1)" }),
      anim(envWrap, [
        { opacity: 1, transform: "none" },
        { opacity: 0, transform: "translateY(70px) scale(0.92)" }
      ], { duration: 480, delay: 140, easing: "ease-in" })
    ]);
    paper.style.removeProperty("transform");
    paper.style.opacity = "1";
    st.ready = true;
    if (window.Snow) window.Snow.burst(window.innerWidth / 2, window.innerHeight * 0.3, 14);
  }

  async function closeReader() {
    const st = reader;
    if (!st || st.closing || !st.ready) return;
    st.closing = true;
    await Promise.all([
      anim(st.paper, [
        { opacity: 1, transform: "translate(-50%,-50%)" },
        { opacity: 0, transform: "translate(-50%,-50%) translateY(50px) scale(0.6)" }
      ], { duration: 340, easing: "ease-in" }),
      anim(st.envWrap, [
        { opacity: 0, transform: "translateY(70px) scale(0.92)" },
        { opacity: 1, transform: "none" }
      ], { duration: 340, delay: 80 })
    ]);
    st.env.classList.remove("open");
    await sleep(520);
    const cardEnv = st.card.isConnected ? st.card.querySelector(".env") : null;
    if (cardEnv) {
      const a = cardEnv.getBoundingClientRect(), b = st.env.getBoundingClientRect();
      const dx = a.left + a.width / 2 - (b.left + b.width / 2);
      const dy = a.top + a.height / 2 - (b.top + b.height / 2);
      await anim(st.envWrap, [
        { transform: "none" },
        { transform: "translate(" + dx + "px," + dy + "px) scale(" + (a.width / b.width) + ")" }
      ], { duration: 460, easing: "cubic-bezier(0.5,0,0.2,1)" });
    }
    st.card.style.visibility = "";
    st.overlay.classList.remove("show");
    await sleep(300);
    st.overlay.remove();
    reader = null;
    if (!composeOpen) body.classList.remove("no-scroll");
  }

  async function enterAuthorMode() {
    body.classList.replace("is-guest", "is-author");
    $("#mailbox-btn").hidden = true;
    $("#logout-btn").hidden = false;
    $("#mailbox").hidden = false;
    await loadLetters();
    subscribe();
    try {
      if (letters.length && !store.getItem("mails_hint")) {
        store.setItem("mails_hint", "1");
        setTimeout(function () { toast("İpucu: bir mektuba uzun basarak seçebilir ve silebilirsin.", "ok"); }, 1200);
      }
    } catch (e) { /* yok say */ }
  }

  async function initAuth() {
    if (!sb) return;
    let session = null;
    try { session = (await sb.auth.getSession()).data.session; } catch (e) { /* misafir */ }
    if (!session) return;
    let ok = false;
    try { ok = (await sb.rpc("is_author")).data === true; } catch (e) { /* misafir */ }
    if (ok) await enterAuthorMode();
    else {
      try { await sb.auth.signOut(); } catch (e) { /* yok say */ }
      toast("Bu Google hesabı yazar listesinde değil.", "err");
    }
  }

  // =================================================================
  //  BASLAT
  // =================================================================
  buildOptions();
  $("#write-btn").addEventListener("click", openCompose);
  $("#compose-x").addEventListener("click", closeCompose);
  $("#compose").addEventListener("pointerdown", function (e) { if (e.target === this) closeCompose(); });
  $("#compose-form").addEventListener("submit", onSubmit);
  $("#f-name").addEventListener("input", renderPreview);
  $("#f-name").addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); $("#f-msg").focus(); } });
  $("#f-msg").addEventListener("input", function () {
    $("#f-count").textContent = this.value.length + " / " + (C.MAX_MESSAGE || 2000);
    renderPreview();
  });
  $("#logout-btn").addEventListener("click", async function () {
    try { await sb.auth.signOut(); } catch (e) { /* yok say */ }
    window.location.reload();
  });
  $("#sel-cancel").addEventListener("click", exitSelect);
  $("#sel-all").addEventListener("click", selectAllToggle);
  $("#sel-del").addEventListener("click", deleteSelected);
  document.addEventListener("keydown", function (e) {
    if (e.key !== "Escape") return;
    if (reader) closeReader(); else if (composeOpen) closeCompose(); else if (selecting) exitSelect();
  });

  refreshCount();
  setInterval(refreshCount, 60000);
  initAuth();
})();
