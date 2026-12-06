// ---------------------------------------------------------------
// index.js - ana ekran (giris yapmis kullanici):
//   * mektup yazma (arkadasa / rastgele biri / cevap) + gonderme animasyonu
//   * sekmeli mektup kutusu: Gelen, Rastgele, Giden (+ Arkadaslar sekmesi account.js'de)
//   * zarf hover animasyonu, mektup acma animasyonu, uzun basip secip silme
// Gonderenin kimligi tarayiciya gelmez; sunucu "who" alanini maskeler.
// ---------------------------------------------------------------
(function () {
  "use strict";
  const M = window.Mails;
  if (!M) return;
  const C = M.C, el = M.el, sleep = M.sleep, anim = M.anim, toast = M.toast;
  const api = M.api, S = M.state;
  const $ = function (s, r) { return (r || document).querySelector(s); };
  const body = document.body;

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
  // Canli sayac: veritabani yeni yazar oldukca herkese acik "stats" kanalina sayiyi yayinlar.
  // Telefonlarda sekme arka plana inince baglanti kopabilir; bu yuzden kanal durumu izlenir,
  // sayfa tekrar gorunur/odakli/cevrimici oldugunda sayi yeniden cekilir ve kanal yeniden kurulur.
  let statsCh = null, statsTimer = 0;
  function watchCount() {
    if (!M.sb) return;
    try {
      if (statsCh) { const old = statsCh; statsCh = null; M.sb.removeChannel(old); }
      const ch = M.sb.channel("stats");
      statsCh = ch;
      ch.on("broadcast", { event: "count" }, function (m) {
        const n = m && m.payload && m.payload.count;
        if (typeof n === "number") setCount(n);
      }).subscribe(function (status) {
        if (ch !== statsCh) return;                 // eski kanalin durumu: yok say
        if (status === "SUBSCRIBED") refreshCount();
        else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") {
          clearTimeout(statsTimer);
          statsTimer = setTimeout(function () { if (!document.hidden) watchCount(); }, 4000);
        }
      });
    } catch (e) { /* canli sayac kapali, periyodik yenileme yeterli */ }
  }
  function wakeCount() {
    if (document.hidden) return;
    refreshCount();
    if (!statsCh || statsCh.state !== "joined") watchCount();
  }
  watchCount();
  document.addEventListener("visibilitychange", function () { if (!document.hidden) wakeCount(); });
  window.addEventListener("focus", wakeCount);
  window.addEventListener("pageshow", wakeCount);
  window.addEventListener("online", wakeCount);
  setInterval(function () { if (!document.hidden) refreshCount(); }, 20000);

  // =================================================================
  //  MEKTUP YAZMA
  // =================================================================
  const style = Object.assign({}, M.DEFAULT_STYLE);
  let composeOpen = false, sending = false;
  // mode.to: 'random' | 'friend'; mode.replyTo: cevap verilen mektup (varsa)
  const mode = { to: "random", replyTo: null };

  // ---------- Sayfa ici renk tekerlegi (tarayici popup'i yok): daire = ton + doygunluk, kaydirgac = parlaklik ----------
  function hsv2hex(h, s, v) {
    const f = function (n) { const k = (n + h / 60) % 6; return v - v * s * Math.max(Math.min(k, 4 - k, 1), 0); };
    return "#" + [f(5), f(3), f(1)].map(function (x) { return Math.round(x * 255).toString(16).padStart(2, "0"); }).join("");
  }
  function hex2hsv(hex) {
    const r = parseInt(hex.slice(1, 3), 16) / 255, g = parseInt(hex.slice(3, 5), 16) / 255, b = parseInt(hex.slice(5, 7), 16) / 255;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
    let h = 0;
    if (d) {
      if (mx === r) h = ((g - b) / d) % 6; else if (mx === g) h = (b - r) / d + 2; else h = (r - g) / d + 4;
      h = (h * 60 + 360) % 360;
    }
    return { h: h, s: mx ? d / mx : 0, v: mx };
  }
  function makeWheel(onChange, initHex) {
    const SIZE = 176, dpr = Math.min(window.devicePixelRatio || 1, 2), PX = Math.round(SIZE * dpr);
    const root = el("div", "wheel");
    const wrap = el("div", "wheel-wrap");
    const cv = document.createElement("canvas");
    cv.width = PX; cv.height = PX; cv.style.width = SIZE + "px"; cv.style.height = SIZE + "px";
    cv.setAttribute("aria-label", "Renk tekerleği");
    const thumb = el("span", "wheel-thumb");
    wrap.append(cv, thumb);
    const val = document.createElement("input");
    val.type = "range"; val.min = "0"; val.max = "100"; val.className = "wheel-val";
    val.setAttribute("aria-label", "Parlaklık");
    const label = el("span", "wheel-hex");
    root.append(wrap, val, label);
    const st = Object.assign({ h: 0, s: 1, v: 1 }, initHex ? hex2hsv(initHex) : {});
    const ctx = cv.getContext("2d");
    let active = false;

    function drawWheel() {
      const img = ctx.createImageData(PX, PX), R = PX / 2;
      for (let y = 0; y < PX; y++) for (let x = 0; x < PX; x++) {
        const dx = x + 0.5 - R, dy = y + 0.5 - R, r = Math.hypot(dx, dy);
        if (r > R) continue;
        const hex = hsv2hex((Math.atan2(dy, dx) * 180 / Math.PI + 360) % 360, r / R, st.v);
        const i = (y * PX + x) * 4;
        img.data[i] = parseInt(hex.slice(1, 3), 16); img.data[i + 1] = parseInt(hex.slice(3, 5), 16);
        img.data[i + 2] = parseInt(hex.slice(5, 7), 16); img.data[i + 3] = 255;
      }
      ctx.putImageData(img, 0, 0);
    }
    function cur() { return hsv2hex(st.h, st.s, st.v); }
    function paintUI() {
      const a = st.h * Math.PI / 180, R = SIZE / 2;
      thumb.style.left = (R + Math.cos(a) * st.s * R) + "px";
      thumb.style.top = (R + Math.sin(a) * st.s * R) + "px";
      thumb.style.background = cur();
      val.value = String(Math.round(st.v * 100));
      val.style.background = "linear-gradient(90deg,#000," + hsv2hex(st.h, st.s, 1) + ")";
      label.textContent = cur().toUpperCase();
    }
    function pick(e) {
      const r = cv.getBoundingClientRect(), R = SIZE / 2;
      const dx = e.clientX - r.left - R, dy = e.clientY - r.top - R;
      st.s = Math.min(1, Math.hypot(dx, dy) / R);
      st.h = (Math.atan2(dy, dx) * 180 / Math.PI + 360) % 360;
      paintUI(); onChange(cur());
    }
    cv.addEventListener("pointerdown", function (e) {
      active = true; try { cv.setPointerCapture(e.pointerId); } catch (err) { /* yok say */ }
      pick(e); e.preventDefault();
    });
    cv.addEventListener("pointermove", function (e) { if (active) pick(e); });
    cv.addEventListener("pointerup", function () { active = false; });
    cv.addEventListener("pointercancel", function () { active = false; });
    val.addEventListener("input", function () {
      st.v = Number(val.value) / 100; drawWheel(); paintUI(); onChange(cur());
    });
    drawWheel(); paintUI();
    return {
      root: root, current: cur,
      set: function (hex) {
        if (!hex || hex.toLowerCase() === cur()) return;
        const n = hex2hsv(hex), vChanged = Math.abs(n.v - st.v) > 0.004;
        st.h = n.h; st.s = n.s; st.v = n.v;
        if (vChanged) drawWheel();
        paintUI();
      }
    };
  }
  function closeWheels() {
    document.querySelectorAll(".wheel-pop").forEach(function (p) { p.hidden = true; });
    document.querySelectorAll(".opt-custom").forEach(function (b) { b.setAttribute("aria-expanded", "false"); });
  }

  // customProp: paletten ozel renk saklanan stil alani (pc / ic / ec). Bos degilse hazir renk secimi gecersiz olur.
  function makeGroup(id, prop, keys, decorate, customProp) {
    const box = $("#" + id);
    box.dataset.prop = prop;
    if (customProp) box.dataset.custom = customProp;
    box.textContent = "";
    keys.forEach(function (k) {
      const b = el("button", "opt");
      b.type = "button";
      b.setAttribute("role", "radio");
      b.dataset.key = k;
      decorate(b, k);
      b.addEventListener("click", function () {
        style[prop] = k;
        if (customProp) style[customProp] = "";
        syncOptions(); renderPreview();
      });
      box.appendChild(b);
    });
    if (customProp) {
      const lab = el("button", "opt opt-custom");
      lab.type = "button";
      lab.title = "Renk tekerleği"; lab.setAttribute("aria-label", "Renk tekerleği ile renk seç");
      lab.setAttribute("aria-expanded", "false");
      lab.dataset.custom = "1";
      const pop = el("div", "wheel-pop");
      pop.hidden = true;
      const wheel = makeWheel(function (hex) {
        style[customProp] = hex;
        syncOptions(); renderPreview();
      }, style[customProp] || "#e0393e");
      pop.appendChild(wheel.root);
      box._wheel = wheel;
      lab.addEventListener("click", function () {
        const open = pop.hidden;
        closeWheels();
        pop.hidden = !open;
        lab.setAttribute("aria-expanded", open ? "true" : "false");
      });
      box.appendChild(lab);
      box.parentNode.appendChild(pop);
    }
  }
  function syncOptions() {
    document.querySelectorAll(".opts[data-prop]").forEach(function (box) {
      const prop = box.dataset.prop, cp = box.dataset.custom;
      const custom = cp ? style[cp] : "";
      box.querySelectorAll(".opt").forEach(function (b) {
        if (b.dataset.custom) {
          b.setAttribute("aria-checked", custom ? "true" : "false");
          if (custom) { b.style.setProperty("--c", custom); if (box._wheel) box._wheel.set(custom); }
          return;
        }
        b.setAttribute("aria-checked", !custom && b.dataset.key === style[prop] ? "true" : "false");
      });
    });
  }
  function buildOptions() {
    makeGroup("o-paper", "paper", Object.keys(M.PAPERS), function (b, k) {
      const P = M.PAPERS[k];
      b.classList.add("opt-paper"); b.title = P.label; b.setAttribute("aria-label", P.label);
      b.style.background = "linear-gradient(135deg," + P.paper + "," + P.paper2 + ")";
    }, "pc");
    makeGroup("o-ink", "ink", Object.keys(M.INKS), function (b, k) {
      const I = M.INKS[k];
      b.title = I.label; b.setAttribute("aria-label", I.label);
      if (I.color) { b.classList.add("opt-ink"); b.style.background = I.color; }
      else { b.classList.add("opt-text"); b.textContent = "Otomatik"; }
    }, "ic");
    makeGroup("o-env", "env", Object.keys(M.ENVS), function (b, k) {
      const E = M.ENVS[k];
      b.title = E.label; b.setAttribute("aria-label", "Zarf: " + E.label);
      if (E.color) { b.classList.add("opt-env"); b.style.background = "linear-gradient(135deg," + M.mix(E.color, "#ffffff", 0.2) + "," + E.color + ")"; }
      else { b.classList.add("opt-text"); b.textContent = "Kağıda uyumlu"; }
    }, "ec");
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

  // ---------- Iki sayfa: Icerik / Tasarim ----------
  let page = 0;
  function setPage(n) {
    closeWheels();
    page = n === 1 ? 1 : 0;
    $("#compose-form").dataset.page = String(page);
    $("#compose-panel").dataset.page = String(page);
    $("#page-tabs").dataset.page = String(page);
    [0, 1].forEach(function (i) {
      const pg = $("#pg-" + i), on = i === page;
      $("#pt-" + i).setAttribute("aria-selected", on ? "true" : "false");
      pg.setAttribute("aria-hidden", on ? "false" : "true");
      if (on) pg.removeAttribute("inert"); else pg.setAttribute("inert", "");
    });
  }

  // Alici bu mektubu kimden gelmis gorecek? (anonim ve arkadas degilse "Anonim")
  function shownFromName() {
    const p = S.profile || {};
    let revealed;
    if (mode.replyTo) revealed = !!(mode.replyTo.who && mode.replyTo.who.is_friend);
    else revealed = mode.to === "friend";
    if (p.anonymous && !revealed) return "Anonim";
    return p.username || "Ben";
  }

  function renderPreview() {
    const msg = $("#f-msg").value;
    const paper = M.buildPaper({
      sender_name: shownFromName(),
      message: msg.trim() ? msg : "Mektubun burada görünecek…",
      created_at: new Date().toISOString(),
      style: Object.assign({}, style)
    });
    if (!msg.trim()) paper.querySelector(".paper-body").classList.add("ph");
    const slot = $("#preview-slot");
    slot.textContent = "";
    slot.appendChild(paper);
    const ew = el("div", "preview-env");
    ew.appendChild(M.buildEnvelope({
      sender_name: shownFromName(), created_at: new Date().toISOString(), style: Object.assign({}, style)
    }));
    slot.appendChild(ew);
  }

  function fillFriends(selectedId) {
    const sel = $("#f-friend");
    sel.textContent = "";
    S.friends.forEach(function (f) {
      const o = el("option", "", f.username);
      o.value = f.friend_id;
      sel.appendChild(o);
    });
    if (selectedId) sel.value = selectedId;
  }

  function updateToNote() {
    const note = $("#to-note");
    const p = S.profile || {};
    if (mode.replyTo) {
      const n = mode.replyTo.who ? mode.replyTo.who.username : "Anonim";
      note.textContent = "Cevap gideceği kişi: " + n + ".";
      return;
    }
    if (mode.to === "random") {
      note.textContent = p.anonymous
        ? "Mektubun rastgele birine gider. Anonim olduğun için seni tanımaz; cevap verirse yazışabilirsiniz."
        : "Mektubun rastgele birine gider ve seni kullanıcı adınla görür.";
    } else if (!S.friends.length) {
      note.textContent = "Henüz arkadaşın yok. Arkadaşlar sekmesinden profil linkini paylaşabilirsin.";
    } else {
      note.textContent = "Arkadaşların seni her zaman gerçek kullanıcı adınla görür.";
    }
  }

  function setTo(kind) {
    mode.to = kind;
    document.querySelectorAll("#to-seg .seg-btn").forEach(function (b) {
      b.setAttribute("aria-checked", b.dataset.to === kind ? "true" : "false");
    });
    $("#f-friend").hidden = kind !== "friend" || !S.friends.length;
    updateToNote();
    renderPreview();
  }

  // opts: { replyTo: letterView } veya { friendId }
  function openCompose(opts) {
    opts = opts || {};
    mode.replyTo = opts.replyTo || null;
    const reply = !!mode.replyTo;
    $("#compose-title").textContent = reply ? "Cevap yaz" : "Bir mektup bırak";
    $("#to-seg").hidden = reply;
    $("#to-box legend").textContent = reply ? "Cevap" : "Kime";
    fillFriends(opts.friendId);
    if (reply) { $("#f-friend").hidden = true; updateToNote(); }
    else setTo(opts.friendId ? "friend" : mode.to);
    setPage(0);
    composeOpen = true;
    $("#compose").classList.add("show");
    body.classList.add("no-scroll");
    renderPreview();
    setTimeout(function () { $("#f-msg").focus({ preventScroll: true }); }, 380);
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
    const msg = $("#f-msg").value.trim();
    if (!msg) { setPage(0); shake($("#f-msg")); toast("Mektubun boş olamaz.", "err"); return; }
    let friendId = null;
    if (!mode.replyTo && mode.to === "friend") {
      friendId = $("#f-friend").value || null;
      if (!friendId) { setPage(0); toast("Önce bir arkadaş seçmelisin.", "err"); return; }
    }

    const letter = {
      sender_name: shownFromName(),
      message: msg.slice(0, C.MAX_MESSAGE || 2000),
      created_at: new Date().toISOString(),
      style: M.packStyle(style)
    };
    const honey = $("#f-hp").value;
    const replyTo = mode.replyTo, to = mode.to;
    const work = async function () {
      if (honey) return { ok: true, fake: true };
      const r = replyTo
        ? await api.replyLetter(replyTo.id, letter.message, letter.style)
        : await api.sendLetter(to, friendId, letter.message, letter.style);
      return r.error ? { ok: false, error: r.error } : { ok: true };
    };

    sending = true; $("#send-btn").disabled = true;
    let res;
    try { res = await runSendAnimation(letter, work); } catch (err) { res = { ok: false, error: err }; }
    sending = false; $("#send-btn").disabled = false;

    if (!res.ok) {
      console.error(res.error);
      toast(api.errText(res.error), "err");
      return;
    }
    $("#f-msg").value = ""; $("#f-count").textContent = "0 / " + (C.MAX_MESSAGE || 2000);
    closeCompose();
    setTimeout(function () { $("#compose-panel").classList.remove("sending"); }, 450);
    toast(replyTo ? "Cevabın yola çıktı ✨" : "Mektubun yola çıktı ✨", "ok");
    if (!res.fake) {
      if (tab === "out") loadList("out");
      refreshCounts();
      setTimeout(refreshCount, 1500);
    }
  }

  // =================================================================
  //  MEKTUP KUTUSU
  // =================================================================
  const TITLES = { direct: "Gelen mektuplar", random: "Rastgele mektuplar", out: "Giden mektuplar", friends: "Arkadaşlar" };
  const EMPTY = {
    direct: ["❄️", "Arkadaşlarından gelen mektuplar burada görünür."],
    random: ["🎲", "Rastgele eşleşmelerden gelen mektuplar burada görünür."],
    out: ["✈️", "Gönderdiğin mektuplar burada görünür."]
  };
  let tab = "direct";
  let letters = [], reader = null, listSeq = 0;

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

  function emptyBox(emoji, text) {
    const b = el("div", "mail-empty");
    b.appendChild(el("span", "big", emoji));
    b.appendChild(el("span", "", text));
    return b;
  }
  function showEmpty() {
    const e = EMPTY[tab] || EMPTY.direct;
    const grid = $("#letter-grid");
    grid.textContent = "";
    grid.appendChild(emptyBox(e[0], e[1]));
  }

  async function deleteSelected() {
    const ids = Array.from(selected);
    if (!ids.length) return;
    const outbox = tab === "out";
    const ok = await confirmBox(
      ids.length === 1 ? "Mektup silinsin mi?" : ids.length + " mektup silinsin mi?",
      outbox
        ? "Mektup giden kutundan silinir ve aldığı kişinin kutusundan da anında kalkar. Bu işlem geri alınamaz."
        : "Seçilen mektuplar gelen kutundan kalıcı olarak silinir. Bu işlem geri alınamaz.",
      "Sil"
    );
    if (!ok) return;
    $("#sel-del").disabled = true;
    const r = await api.deleteLetters(ids, outbox ? "out" : "in");
    if (r.error) {
      console.error(r.error);
      toast("Silinemedi, tekrar dene.", "err");
      updateSelBar();
      return;
    }
    const gone = new Set(ids);
    const removing = Array.from(document.querySelectorAll("#letter-grid .card")).filter(function (c) { return gone.has(c.dataset.id); });
    await Promise.all(removing.map(function (c) {
      return anim(c, [{ opacity: 1, transform: "scale(1)" }, { opacity: 0, transform: "scale(0.85)" }], { duration: 260 })
        .then(function () { c.remove(); });
    }));
    letters = letters.filter(function (l) { return !gone.has(l.id); });
    exitSelect();
    $("#mail-total").textContent = String(letters.length);
    if (!letters.length) showEmpty();
    toast(ids.length + " mektup silindi", "ok");
    refreshCounts();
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
    if (letter._tab !== "out" && !letter.read_at) card.appendChild(el("span", "new-dot"));
    if (letter._tab === "out" && letter.read_at) { const m = el("span", "read-mark", "✓ okundu"); card.appendChild(m); }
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

  function renderLetters() {
    if (selecting) exitSelect();
    const grid = $("#letter-grid");
    grid.textContent = "";
    $("#mail-total").textContent = String(letters.length);
    if (!letters.length) { showEmpty(); return; }
    letters.forEach(function (l, i) { grid.appendChild(makeCard(l, i, false)); });
  }

  function toView(x, t) {
    const name = (x.who && x.who.username) || "Anonim";
    return Object.assign({}, x, {
      sender_name: t === "out" ? "→ " + name : name,
      paper_from: t === "out" ? "Kime: " + name : name,
      _tab: t
    });
  }

  async function loadList(t) {
    const seq = ++listSeq;
    const grid = $("#letter-grid");
    if (!letters.length || t !== tab) { grid.textContent = ""; grid.appendChild(emptyBox("✉️", "Mektuplar getiriliyor…")); }
    const r = t === "out" ? await api.outbox() : await api.inbox(t);
    if (seq !== listSeq || t !== tab) return;       // arada sekme degisti
    if (r.error) {
      console.error(r.error);
      grid.textContent = "";
      grid.appendChild(emptyBox("⚠️", "Mektuplar alınamadı."));
      return;
    }
    letters = (r.data || []).map(function (x) { return toView(x, t); });
    renderLetters();
  }

  // ---------- Sekmeler ----------
  function setTab(t) {
    if (!TITLES[t]) t = "direct";
    if (selecting) exitSelect();
    tab = t;
    document.querySelectorAll("#mailbox .tab").forEach(function (b) {
      b.setAttribute("aria-selected", b.dataset.tab === t ? "true" : "false");
    });
    $("#box-title").textContent = TITLES[t];
    const isFriends = t === "friends";
    $("#letter-grid").hidden = isFriends;
    $("#friends-panel").hidden = !isFriends;
    $("#mail-total").hidden = isFriends;
    if (isFriends) {
      if (M.account) M.account.renderFriends();
    } else {
      letters = [];
      loadList(t);
    }
  }

  function setBadges() {
    const c = S.counts || {};
    const map = { direct: c.direct || 0, random: c.random || 0, friends: c.requests || 0 };
    document.querySelectorAll("#mailbox .tab").forEach(function (b) {
      const n = map[b.dataset.tab] || 0;
      const badge = b.querySelector(".tab-badge");
      if (!badge) return;
      badge.hidden = n <= 0;
      badge.textContent = n > 99 ? "99+" : String(n);
    });
  }
  async function refreshCounts() {
    const r = await api.counts();
    if (r.error || !r.data) return;
    S.counts = { direct: Number(r.data.direct) || 0, random: Number(r.data.random) || 0, requests: Number(r.data.requests) || 0 };
    setBadges();
  }

  // ---------- Mektup acma: zarf merkeze gelir, kapak acilir, kagit cikar ----------
  function markOpened(letter, card) {
    if (letter._tab === "out" || letter.read_at) return;
    letter.read_at = new Date().toISOString();
    const d = card && card.querySelector(".new-dot");
    if (d) d.remove();
    const k = letter.kind === "random" ? "random" : "direct";
    S.counts[k] = Math.max(0, (S.counts[k] || 0) - 1);
    setBadges();
    api.markRead([letter.id]).then(function (r) { if (r.error) refreshCounts(); });
  }

  function buildReaderBar(letter) {
    const bar = el("div", "reader-bar");
    const who = letter.who || { username: "Anonim", anonymous: true };
    if (letter._tab === "out") {
      const chip = el("span", "who-chip static");
      chip.appendChild(M.avatarEl(who, 34));
      chip.appendChild(el("span", "", "Kime: " + who.username));
      bar.appendChild(chip);
      return bar;
    }
    const chip = el("button", "who-chip");
    chip.type = "button";
    chip.setAttribute("aria-label", who.username + " profilini aç");
    chip.appendChild(M.avatarEl(who, 34));
    chip.appendChild(el("span", "", who.username));
    chip.addEventListener("click", function () {
      if (M.account) M.account.showCard(who, { letterId: letter.id });
    });
    bar.appendChild(chip);
    if (letter.kind === "random" || who.is_friend) {
      const rb = el("button", "btn btn-primary", "↩ Cevap yaz");
      rb.type = "button";
      rb.addEventListener("click", async function () {
        await closeReader();
        openCompose({ replyTo: letter });
      });
      bar.appendChild(rb);
    }
    return bar;
  }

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
    const bar = buildReaderBar(letter);
    overlay.append(envWrap, paper, closeBtn, bar);
    body.appendChild(overlay);
    body.classList.add("no-scroll");

    const st = { overlay: overlay, envWrap: envWrap, env: env, paper: paper, card: card, bar: bar, letter: letter, closing: false, ready: false, dead: false };
    reader = st;
    markOpened(letter, card);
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

    if (st.dead) return;

    // 2) kapak acilir (kagit cepte KALIR: kapak tamamen acilmadan kagit yukari cikmaz)
    env.classList.add("open", "hold");
    await sleep(560);
    if (st.dead) return;

    // 3) kucuk kagit zarfin cebinden tamamen yukari cikar (on yuzun ARKASINDAN, icinden gecmeden)
    env.classList.remove("hold");
    env.classList.add("out");
    await sleep(680);
    if (st.dead) return;

    // 4) buyuk kagit, kucuk kagidin durdugu yerden buyuyerek okunur hale gelir; zarf asagi kayip kaybolur
    const mp = env.querySelector(".env-paper").getBoundingClientRect();
    const pr = paper.getBoundingClientRect();
    const px = mp.left + mp.width / 2 - (pr.left + pr.width / 2);
    const py = mp.top + mp.height / 2 - (pr.top + pr.height / 2);
    env.classList.add("no-mini");
    await Promise.all([
      anim(paper, [
        { opacity: 1, transform: "translate(-50%,-50%) translate(" + px + "px," + py + "px) scale(" + (mp.width / pr.width) + ")" },
        { opacity: 1, transform: "translate(-50%,-50%)" }
      ], { duration: 640, easing: "cubic-bezier(0.2,0.9,0.25,1)" }),
      anim(envWrap, [
        { opacity: 1, transform: "none" },
        { opacity: 0, transform: "translateY(70px) scale(0.92)" }
      ], { duration: 480, delay: 140, easing: "ease-in" })
    ]);
    if (st.dead) return;
    paper.style.removeProperty("transform");
    paper.style.opacity = "1";
    st.ready = true;
    bar.classList.add("show");
    if (window.Snow) window.Snow.burst(window.innerWidth / 2, window.innerHeight * 0.3, 14);
  }

  async function closeReader() {
    const st = reader;
    if (!st || st.closing || !st.ready) return;
    st.closing = true;
    st.bar.classList.remove("show");

    // 1) zarf geri gelir (kagit hala onun onunde)
    await anim(st.envWrap, [
      { opacity: 0, transform: "translateY(70px) scale(0.92)" },
      { opacity: 1, transform: "none" }
    ], { duration: 320 });
    if (st.dead) return;

    // 2) buyuk kagit kucuk kagidin (zarfin ustunde duran) yerine kuculur
    const mini = st.env.querySelector(".env-paper");
    const mp = mini.getBoundingClientRect();
    const pr = st.paper.getBoundingClientRect();
    const px = mp.left + mp.width / 2 - (pr.left + pr.width / 2);
    const py = mp.top + mp.height / 2 - (pr.top + pr.height / 2);
    await anim(st.paper, [
      { opacity: 1, transform: "translate(-50%,-50%)" },
      { opacity: 1, transform: "translate(-50%,-50%) translate(" + px + "px," + py + "px) scale(" + (mp.width / pr.width) + ")" }
    ], { duration: 460, easing: "cubic-bezier(0.5,0,0.25,1)" });
    if (st.dead) return;
    st.env.classList.remove("no-mini");
    st.paper.style.opacity = "0";

    // 3) kagit cebe geri kayar, SONRA kapak kapanir
    st.env.classList.add("hold");
    st.env.classList.remove("out");
    await sleep(680);
    st.env.classList.remove("open", "hold");
    await sleep(520);
    if (st.dead) return;

    // 4) zarf kartina geri ucar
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
    if (st.dead) return;
    st.card.style.visibility = "";
    st.overlay.classList.remove("show");
    await sleep(300);
    st.overlay.remove();
    reader = null;
    if (!composeOpen) body.classList.remove("no-scroll");
  }

  // Okunan mektup gonderen tarafindan silindiyse okuma ekrani animasyonsuz kapanir
  function forceCloseReader() {
    const st = reader;
    if (!st) return;
    st.dead = true;
    reader = null;
    st.overlay.classList.remove("show");
    setTimeout(function () { st.overlay.remove(); }, 320);
    if (!composeOpen) body.classList.remove("no-scroll");
  }

  // Gonderen mektubu giden kutusundan silince alici kutusundan canli olarak kalkar
  function removeLettersLive(ids) {
    const gone = new Set(ids.map(String));
    if (reader && reader.letter && gone.has(String(reader.letter.id))) {
      forceCloseReader();
      toast("Gönderen bu mektubu sildi.", "ok");
    }
    if (tab === "out" || tab === "friends") return;
    if (!letters.some(function (l) { return gone.has(String(l.id)); })) return;
    gone.forEach(function (id) { selected.delete(id); });
    letters = letters.filter(function (l) { return !gone.has(String(l.id)); });
    $("#mail-total").textContent = String(letters.length);
    const cards = Array.from(document.querySelectorAll("#letter-grid .card")).filter(function (c) { return gone.has(c.dataset.id); });
    Promise.all(cards.map(function (c) {
      return anim(c, [{ opacity: 1, transform: "scale(1)" }, { opacity: 0, transform: "scale(0.85)" }], { duration: 260 })
        .then(function () { c.remove(); });
    })).then(function () {
      if (!letters.length) { if (selecting) exitSelect(); showEmpty(); }
      else if (selecting) { if (selected.size === 0) exitSelect(); else updateSelBar(); }
    });
  }

  // Sunucudan canli olay geldi (account.js cagirir). row: events satiri (letter_deleted icin ref = silinen mektuplar)
  function onEvent(kind, row) {
    refreshCounts();
    if (kind === "letter_deleted") {
      let ids = row && row.ref;
      if (typeof ids === "string") ids = ids.replace(/^\{|\}$/g, "").split(",").filter(Boolean);
      if (Array.isArray(ids) && ids.length) removeLettersLive(ids);
      else if (!reader && !selecting && !sending && tab !== "friends" && tab !== "out") loadList(tab);
      return;
    }
    if (reader || selecting || sending) return;
    if ((kind === "letter" && tab === "direct") || (kind === "random_letter" && tab === "random")) loadList(tab);
  }

  // =================================================================
  //  BASLAT
  // =================================================================
  M.mailbox = {
    setTab: setTab, getTab: function () { return tab; }, reload: function () { if (tab !== "friends") loadList(tab); },
    refreshCounts: refreshCounts, setBadges: setBadges, onEvent: onEvent,
    openCompose: openCompose, confirmBox: confirmBox
  };

  buildOptions();
  $("#write-btn").addEventListener("click", function () { openCompose(); });
  $("#compose-x").addEventListener("click", closeCompose);
  $("#compose").addEventListener("pointerdown", function (e) { if (e.target === this) closeCompose(); });
  $("#compose-form").addEventListener("submit", onSubmit);
  document.querySelectorAll("#page-tabs .page-tab").forEach(function (b) {
    b.addEventListener("click", function () { setPage(Number(b.dataset.page)); });
  });
  $("#to-design").addEventListener("click", function () { setPage(1); });
  $("#to-content").addEventListener("click", function () { setPage(0); });
  setPage(0);
  document.querySelectorAll("#to-seg .seg-btn").forEach(function (b) {
    b.addEventListener("click", function () { setTo(b.dataset.to); });
  });
  $("#f-msg").addEventListener("input", function () {
    $("#f-count").textContent = this.value.length + " / " + (C.MAX_MESSAGE || 2000);
    renderPreview();
  });
  document.querySelectorAll("#mailbox .tab").forEach(function (b) {
    b.addEventListener("click", function () { setTab(b.dataset.tab); });
  });
  $("#sel-cancel").addEventListener("click", exitSelect);
  $("#sel-all").addEventListener("click", selectAllToggle);
  $("#sel-del").addEventListener("click", deleteSelected);
  document.addEventListener("keydown", function (e) {
    if (e.key !== "Escape") return;
    if (reader) closeReader(); else if (composeOpen) closeCompose(); else if (selecting) exitSelect();
  });

  refreshCount();
})();
