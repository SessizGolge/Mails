// ---------------------------------------------------------------
// core.js - ortak parcalar: Supabase istemcisi, mektup secenekleri,
// kagit (paper) ve zarf (envelope) olusturucular, yardimcilar.
// Kullanici metni HER ZAMAN textContent ile yazilir (XSS yok).
// ---------------------------------------------------------------
(function () {
  "use strict";

  const C = window.APP_CONFIG || {};
  const RM = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const configured = !!(
    C.SUPABASE_URL && C.SUPABASE_ANON_KEY &&
    !/YOUR-/i.test(C.SUPABASE_URL + C.SUPABASE_ANON_KEY)
  );

  let sb = null;
  if (configured && window.supabase && window.supabase.createClient) {
    sb = window.supabase.createClient(C.SUPABASE_URL, C.SUPABASE_ANON_KEY, {
      auth: { flowType: "pkce", persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
    });
  }

  // ---------- Mektup ozellestirme secenekleri ----------
  const PAPERS = {
    krem:  { label: "Krem",  paper: "#fff6e0", paper2: "#f1dfb4", env: "#b3262f", envDark: "#86191f", envLight: "#d1424c", ink: "#2b2118" },
    kar:   { label: "Kar",   paper: "#f6fbff", paper2: "#d9e8f7", env: "#3a6db5", envDark: "#294f87", envLight: "#5b8fd4", ink: "#1d2b45" },
    cam:   { label: "Çam",   paper: "#eef8ea", paper2: "#cfe6c8", env: "#1f6b4a", envDark: "#154b34", envLight: "#2f8c63", ink: "#17301f" },
    gul:   { label: "Gül",   paper: "#fff0f4", paper2: "#f8cfdb", env: "#c8426b", envDark: "#9a2d4f", envLight: "#e0678a", ink: "#4a1a2a" },
    altin: { label: "Altın", paper: "#fff4c9", paper2: "#f2d98a", env: "#a8741b", envDark: "#7a5311", envLight: "#cf9a36", ink: "#3b2a08" },
    gece:  { label: "Gece",  paper: "#2a3866", paper2: "#161f40", env: "#5a3fa0", envDark: "#3f2b76", envLight: "#7a5cc4", ink: "#f4ecd0" }
  };
  const INKS = {
    auto:     { label: "Otomatik", color: null },
    siyah:    { label: "Siyah",    color: "#241c15" },
    kirmizi:  { label: "Kırmızı",  color: "#a3202e" },
    yesil:    { label: "Yeşil",    color: "#1f6b3a" },
    mavi:     { label: "Mavi",     color: "#1d3f8f" },
    krem:     { label: "Krem",     color: "#f4ecd0" }
  };
  const FONTS = {
    el:    { label: "El yazısı", css: "'Caveat', 'Segoe Script', cursive",       fs: 1.3 },
    zarif: { label: "Zarif",     css: "'Dancing Script', 'Segoe Script', cursive", fs: 1.12 },
    klasik:{ label: "Klasik",    css: "'Lora', Georgia, serif",                  fs: 0.95 },
    rahat: { label: "Rahat",     css: "'Patrick Hand', 'Comic Sans MS', cursive", fs: 1.05 }
  };
  // Zarf renkleri: "auto" = kagidin renginden gelir; digerleri hazir renkler. Palet icin ec (ozel renk).
  const ENVS = {
    auto:    { label: "Kağıda uyumlu", color: null },
    kirmizi: { label: "Kırmızı", color: "#b3262f" },
    mavi:    { label: "Mavi",    color: "#3a6db5" },
    cam:     { label: "Çam",     color: "#1f6b4a" },
    gul:     { label: "Gül",     color: "#c8426b" },
    altin:   { label: "Altın",   color: "#a8741b" },
    mor:     { label: "Mor",     color: "#5a3fa0" },
    kahve:   { label: "Kahve",   color: "#6b4423" },
    gri:     { label: "Gri",     color: "#4b5160" }
  };
  const STAMPS = ["❄️", "🎄", "⭐", "❤️", "🔔", "🎁", "⛄", "🦌"];
  const BORDERS = { yok: "Düz", seker: "Şeker", altin: "Altın", isik: "Işıklar" };
  // pc / ic / ec: paletten secilen ozel renkler (kagit / murekkep / zarf). Bos = hazir renk kullanilir.
  const DEFAULT_STYLE = { paper: "krem", ink: "auto", font: "el", stamp: "❄️", border: "yok", env: "auto", pc: "", ic: "", ec: "" };
  const HEX_RE = /^#[0-9a-f]{6}$/i;

  // ---------- Renk yardimcilari ----------
  function hexToRgb(h) { return [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)]; }
  function rgbToHex(r) {
    return "#" + r.map(function (v) { return Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0"); }).join("");
  }
  function mix(a, b, t) {
    const x = hexToRgb(a), y = hexToRgb(b);
    return rgbToHex([x[0] + (y[0] - x[0]) * t, x[1] + (y[1] - x[1]) * t, x[2] + (y[2] - x[2]) * t]);
  }
  function lum(h) {
    const c = hexToRgb(h).map(function (v) { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); });
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  }

  function normStyle(raw) {
    const s = Object.assign({}, DEFAULT_STYLE);
    if (raw && typeof raw === "object") {
      if (typeof raw.env === "string" && Object.prototype.hasOwnProperty.call(ENVS, raw.env)) s.env = raw.env;
      ["pc", "ic", "ec"].forEach(function (k) {
        if (typeof raw[k] === "string" && HEX_RE.test(raw[k])) s[k] = raw[k].toLowerCase();
      });
      if (typeof raw.paper === "string" && Object.prototype.hasOwnProperty.call(PAPERS, raw.paper)) s.paper = raw.paper;
      if (typeof raw.ink === "string" && Object.prototype.hasOwnProperty.call(INKS, raw.ink)) s.ink = raw.ink;
      if (typeof raw.font === "string" && Object.prototype.hasOwnProperty.call(FONTS, raw.font)) s.font = raw.font;
      if (typeof raw.border === "string" && Object.prototype.hasOwnProperty.call(BORDERS, raw.border)) s.border = raw.border;
      if (STAMPS.indexOf(raw.stamp) !== -1) s.stamp = raw.stamp;
    }
    return s;
  }
  // Sunucuya giden hali: bos ozel renkler atilir (kucuk kalir).
  function packStyle(st) {
    const n = normStyle(st), o = {};
    Object.keys(n).forEach(function (k) { if (n[k] !== "") o[k] = n[k]; });
    return o;
  }

  // ---------- Yardimcilar ----------
  function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  function fmtDate(iso) {
    const d = iso ? new Date(iso) : new Date();
    return d.toLocaleDateString("tr-TR", { day: "numeric", month: "long", year: "numeric" });
  }
  function fmtShort(iso) {
    const d = iso ? new Date(iso) : new Date();
    return d.toLocaleDateString("tr-TR", { day: "numeric", month: "short" });
  }
  function sleep(ms) { return new Promise(function (r) { setTimeout(r, RM ? 1 : ms); }); }

  // Web Animations API sarmalayici: bitince son durumu inline yazar.
  function anim(node, keyframes, options) {
    const o = Object.assign({ fill: "both", easing: "ease" }, options || {});
    if (RM) { o.duration = 1; o.delay = 0; }
    let a;
    try { a = node.animate(keyframes, o); } catch (e) { return Promise.resolve(); }
    return a.finished.then(function () {
      try { a.commitStyles(); } catch (e) { /* gorunmeyen eleman */ }
      a.cancel();
    }).catch(function () {});
  }

  function toast(msg, kind) {
    let wrap = document.getElementById("toasts");
    if (!wrap) {
      wrap = el("div", "toast-wrap");
      wrap.id = "toasts";
      wrap.setAttribute("aria-live", "polite");
      document.body.appendChild(wrap);
    }
    const t = el("div", "toast " + (kind || ""), msg);
    wrap.appendChild(t);
    requestAnimationFrame(function () { t.classList.add("in"); });
    setTimeout(function () {
      t.classList.remove("in");
      setTimeout(function () { t.remove(); }, 400);
    }, 4200);
  }

  function applyTheme(node, st) {
    const P = PAPERS[st.paper], F = FONTS[st.font];
    const paper = st.pc || P.paper;
    const paper2 = st.pc ? mix(st.pc, "#000000", 0.13) : P.paper2;
    // murekkep: paletteki renk > hazir renk > kagidin rengine gore okunur renk
    const autoInk = st.pc ? (lum(st.pc) > 0.4 ? "#2b2118" : "#f4ecd0") : P.ink;
    const ink = st.ic || INKS[st.ink].color || autoInk;
    // zarf: paletteki renk > hazir zarf rengi > kagida uyumlu
    const base = st.ec || ENVS[st.env].color;
    let env = P.env, dark = P.envDark, light = P.envLight;
    if (base) { env = base; dark = mix(base, "#000000", 0.3); light = mix(base, "#ffffff", 0.2); }
    node.style.setProperty("--paper", paper);
    node.style.setProperty("--paper2", paper2);
    node.style.setProperty("--ink", ink);
    node.style.setProperty("--paper-font", F.css);
    node.style.setProperty("--fs", String(F.fs));
    node.style.setProperty("--env", env);
    node.style.setProperty("--env-dark", dark);
    node.style.setProperty("--env-light", light);
    node.style.setProperty("--mini-paper", paper);
  }

  // ---------- Kagit: ad, mesaj, kosede tarih ----------
  function buildPaper(letter) {
    const st = normStyle(letter.style);
    const p = el("article", "paper");
    p.dataset.border = st.border;
    applyTheme(p, st);
    p.appendChild(el("span", "paper-stamp", st.stamp));
    p.appendChild(el("h3", "paper-from", letter.paper_from || letter.sender_name || ""));
    p.appendChild(el("div", "paper-body", letter.message || ""));
    p.appendChild(el("time", "paper-date", fmtDate(letter.created_at)));
    return p;
  }

  // ---------- Zarf ----------
  function buildEnvelope(letter, opts) {
    opts = opts || {};
    const st = normStyle(letter.style);
    const env = el("div", "env");
    applyTheme(env, st);
    env.appendChild(el("div", "env-back"));
    const mini = el("div", "env-paper");
    for (let i = 0; i < 5; i++) mini.appendChild(el("i"));
    env.appendChild(mini);
    env.appendChild(el("div", "env-front"));
    if (opts.label !== false) {
      const lab = el("div", "env-label");
      lab.appendChild(el("span", "env-name", letter.sender_name || ""));
      lab.appendChild(el("span", "env-date", fmtShort(letter.created_at)));
      env.appendChild(lab);
    }
    env.appendChild(el("div", "env-flap"));
    env.appendChild(el("div", "env-seal", st.stamp));
    return env;
  }

  // ---------- Sayac ----------
  async function fetchCount() {
    if (!sb) return null;
    try {
      const r = await sb.rpc("letter_writer_count");
      return r.error ? null : r.data;
    } catch (e) { return null; }
  }

  function redirectBase() { return new URL("./", window.location.href).href; }

  // ---------- Profil fotografi / avatar ----------
  function avatarUrl(path) {
    if (!path || !C.SUPABASE_URL) return null;
    return C.SUPABASE_URL.replace(/\/$/, "") + "/storage/v1/object/public/avatars/" +
      String(path).split("/").map(encodeURIComponent).join("/");
  }
  function silhouette() {
    const ns = "http://www.w3.org/2000/svg";
    const s = document.createElementNS(ns, "svg");
    s.setAttribute("viewBox", "0 0 24 24");
    s.setAttribute("aria-hidden", "true");
    const c = document.createElementNS(ns, "circle");
    c.setAttribute("cx", "12"); c.setAttribute("cy", "8.5"); c.setAttribute("r", "4");
    const p = document.createElementNS(ns, "path");
    p.setAttribute("d", "M4 21c0-4.4 3.6-7 8-7s8 2.6 8 7");
    s.appendChild(c); s.appendChild(p);
    return s;
  }
  function hueOf(name) {
    let h = 0;
    for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) % 360;
    return h;
  }
  function fillAvatarFallback(a, who) {
    a.textContent = "";
    if (!who || who.anonymous) { a.classList.add("anon"); a.appendChild(silhouette()); return; }
    const name = who.username || "?";
    a.textContent = name.charAt(0).toUpperCase();
    a.style.background = "hsl(" + hueOf(name) + " 50% 42%)";
  }
  // who: {username, avatar_path, anonymous}. Anonimse varsayilan silüet gosterilir.
  function avatarEl(who, size) {
    const a = el("span", "avatar");
    if (size) a.style.setProperty("--sz", size + "px");
    const url = who && !who.anonymous ? avatarUrl(who.avatar_path) : null;
    if (url) {
      const img = document.createElement("img");
      img.alt = ""; img.decoding = "async"; img.referrerPolicy = "no-referrer";
      img.addEventListener("error", function () { img.remove(); fillAvatarFallback(a, who); });
      img.src = url;
      a.appendChild(img);
    } else {
      fillAvatarFallback(a, who);
    }
    return a;
  }

  // Sosyal hesap linkleri: sadece dogrulanmis kullanici adindan, sabit alan adiyla uretilir.
  const HANDLE_RE = /^[A-Za-z0-9._]{1,30}$/;
  function socialLink(kind, handle) {
    if (!handle || !HANDLE_RE.test(handle)) return null;
    if (kind === "instagram") return "https://www.instagram.com/" + handle + "/";
    if (kind === "tiktok") return "https://www.tiktok.com/@" + handle;
    return null;
  }

  function safeStorage() {
    try { return window.localStorage; } catch (e) { return null; }
  }

  window.Mails = {
    C: C, RM: RM, sb: sb, configured: configured,
    PAPERS: PAPERS, INKS: INKS, FONTS: FONTS, ENVS: ENVS, STAMPS: STAMPS, BORDERS: BORDERS,
    DEFAULT_STYLE: DEFAULT_STYLE, normStyle: normStyle, packStyle: packStyle, mix: mix,
    el: el, fmtDate: fmtDate, fmtShort: fmtShort, sleep: sleep, anim: anim, toast: toast,
    buildPaper: buildPaper, buildEnvelope: buildEnvelope,
    fetchCount: fetchCount, redirectBase: redirectBase, storage: safeStorage,
    avatarUrl: avatarUrl, avatarEl: avatarEl, socialLink: socialLink, HANDLE_RE: HANDLE_RE,
    state: { session: null, uid: null, profile: null, friends: [], counts: { direct: 0, random: 0, requests: 0 } }
  };
})();
