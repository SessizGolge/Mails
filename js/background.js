// ---------------------------------------------------------------
// background.js
// 1) assets/bg-mobile.jpg (9:16) / assets/bg-desktop.jpg (16:9) varsa onu kullanir
//    (ekrana gore secilir, background-size: cover ile her cihaza oturur).
// 2) Dosyalar yoksa: kodla cizilen yilbasi gece manzarasi (gecici arkaplan).
// ---------------------------------------------------------------
(function () {
  "use strict";
  const bg = document.getElementById("bg");
  const canvas = document.getElementById("bg-canvas");
  if (!bg || !canvas) return;
  const C = window.APP_CONFIG || {};
  const portraitMQ = window.matchMedia("(orientation: portrait)");
  let mode = "procedural"; // "image" | "procedural"
  let currentUrl = "";
  let resizeTimer = 0;

  function rng(seed) {
    return function () {
      seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function aurora(g, x, y, rx, ry, col, rot) {
    g.save(); g.translate(x, y); g.rotate(rot); g.scale(1, ry / rx);
    const gr = g.createRadialGradient(0, 0, 0, 0, 0, rx / 2);
    gr.addColorStop(0, col); gr.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = gr; g.fillRect(-rx, -rx, rx * 2, rx * 2);
    g.restore();
  }

  function pine(g, x, y, s, col, snow) {
    const tiers = 4;
    g.fillStyle = col;
    for (let k = 0; k < tiers; k++) {
      const ty = y - s * (0.2 + k * 0.22), hw = s * (0.36 - k * 0.062), th = s * 0.34;
      g.beginPath(); g.moveTo(x, ty - th); g.lineTo(x + hw, ty); g.lineTo(x - hw, ty); g.closePath(); g.fill();
    }
    g.fillStyle = snow;
    for (let k = 0; k < tiers; k++) {
      const ty = y - s * (0.2 + k * 0.22), hw = s * (0.36 - k * 0.062), th = s * 0.34;
      g.beginPath(); g.moveTo(x, ty - th); g.lineTo(x + hw * 0.55, ty - th * 0.45); g.lineTo(x - hw * 0.55, ty - th * 0.45); g.closePath(); g.fill();
    }
  }

  function drawScene() {
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    const w = window.innerWidth, h = window.innerHeight;
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
    const g = canvas.getContext("2d");
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const R = rng(2026);
    const portrait = h > w;

    // gokyuzu
    const sky = g.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0, "#030818"); sky.addColorStop(0.45, "#0f2155");
    sky.addColorStop(0.75, "#2a4283"); sky.addColorStop(1, "#4d5f9c");
    g.fillStyle = sky; g.fillRect(0, 0, w, h);

    aurora(g, w * 0.32, h * 0.24, w * 1.0, h * 0.30, "rgba(70,255,190,0.16)", -0.22);
    aurora(g, w * 0.68, h * 0.18, w * 0.9, h * 0.24, "rgba(150,120,255,0.14)", 0.16);

    // yildizlar
    const stars = Math.round((w * h) / 5200);
    for (let i = 0; i < stars; i++) {
      const x = R() * w, y = R() * h * 0.72, r = R() * 1.1 + 0.25;
      g.globalAlpha = 0.25 + R() * 0.75;
      g.fillStyle = R() > 0.85 ? "#ffe9b0" : "#ffffff";
      g.beginPath(); g.arc(x, y, r, 0, 6.2832); g.fill();
    }
    g.globalAlpha = 1;

    // ay
    const mx = w * (portrait ? 0.72 : 0.8), my = h * 0.17, mr = Math.min(w, h) * 0.065;
    const glow = g.createRadialGradient(mx, my, mr * 0.5, mx, my, mr * 5);
    glow.addColorStop(0, "rgba(255,244,205,0.45)"); glow.addColorStop(1, "rgba(255,244,205,0)");
    g.fillStyle = glow; g.fillRect(mx - mr * 5, my - mr * 5, mr * 10, mr * 10);
    g.fillStyle = "#fdf6d8"; g.beginPath(); g.arc(mx, my, mr, 0, 6.2832); g.fill();
    g.fillStyle = "rgba(200,190,150,0.35)";
    [[-0.3, -0.2, 0.22], [0.25, 0.1, 0.17], [-0.1, 0.35, 0.12]].forEach(function (c) {
      g.beginPath(); g.arc(mx + c[0] * mr, my + c[1] * mr, c[2] * mr, 0, 6.2832); g.fill();
    });

    // tepeler
    const layers = [
      { base: 0.66, amp: 0.035, top: "#3a5494", bot: "#1c2f66", tree: "#142450", snow: "#4d6aa8", trees: 0.5, ts: 0.05 },
      { base: 0.75, amp: 0.040, top: "#6b86c2", bot: "#2a4283", tree: "#10204a", snow: "#8ea6d8", trees: 0.7, ts: 0.075 },
      { base: 0.86, amp: 0.030, top: "#eef5ff", bot: "#a9c0e6", tree: "#0b1a3d", snow: "#e8f1ff", trees: 0.45, ts: 0.115 }
    ];
    const hillFns = [];
    layers.forEach(function (L, li) {
      const p1 = R() * 6, p2 = R() * 6, f1 = 0.004 + R() * 0.003, f2 = 0.011 + R() * 0.004;
      const fn = function (x) { return h * L.base + Math.sin(x * f1 + p1) * h * L.amp + Math.sin(x * f2 + p2) * h * L.amp * 0.5; };
      hillFns.push(fn);
      const gr = g.createLinearGradient(0, h * (L.base - 0.05), 0, h);
      gr.addColorStop(0, L.top); gr.addColorStop(1, L.bot);
      g.fillStyle = gr; g.beginPath(); g.moveTo(0, h);
      for (let x = 0; x <= w + 8; x += 8) g.lineTo(x, fn(x));
      g.lineTo(w, h); g.closePath(); g.fill();
      const n = Math.round((w / 38) * L.trees);
      for (let i = 0; i < n; i++) {
        const x = R() * w;
        if (li === 1 && Math.abs(x - w * (portrait ? 0.3 : 0.2)) < Math.min(w, h) * 0.09) continue;
        pine(g, x, fn(x) + 4, Math.min(w, h) * L.ts * (0.7 + R() * 0.6), L.tree, L.snow);
      }
    });

    // kulube
    const cw = Math.min(w, h) * 0.12, cx = w * (portrait ? 0.3 : 0.2), cy = hillFns[1](cx) + 2;
    const spill = g.createRadialGradient(cx, cy, 0, cx, cy, cw * 2.2);
    spill.addColorStop(0, "rgba(255,200,100,0.35)"); spill.addColorStop(1, "rgba(255,200,100,0)");
    g.fillStyle = spill; g.fillRect(cx - cw * 2.2, cy - cw * 2.2, cw * 4.4, cw * 4.4);
    g.fillStyle = "#2b1a1f"; g.fillRect(cx - cw / 2, cy - cw * 0.55, cw, cw * 0.55);
    g.fillStyle = "#eaf2ff"; g.beginPath();
    g.moveTo(cx - cw * 0.62, cy - cw * 0.52); g.lineTo(cx, cy - cw * 1.05); g.lineTo(cx + cw * 0.62, cy - cw * 0.52); g.closePath(); g.fill();
    g.fillStyle = "#ffd77a"; g.fillRect(cx - cw * 0.28, cy - cw * 0.42, cw * 0.22, cw * 0.22);
    g.fillRect(cx + cw * 0.08, cy - cw * 0.42, cw * 0.22, cw * 0.22);
    g.fillStyle = "#2b1a1f"; g.fillRect(cx + cw * 0.28, cy - cw * 0.98, cw * 0.1, cw * 0.28);

    // kenar karartma
    const vg = g.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.3, w / 2, h / 2, Math.max(w, h) * 0.8);
    vg.addColorStop(0, "rgba(0,0,0,0)"); vg.addColorStop(1, "rgba(0,0,10,0.5)");
    g.fillStyle = vg; g.fillRect(0, 0, w, h);
  }

  function useProcedural() {
    mode = "procedural"; currentUrl = "";
    bg.classList.remove("has-image");
    bg.style.backgroundImage = "";
    drawScene();
  }

  function pickImage() {
    const url = portraitMQ.matches ? C.BG_MOBILE : C.BG_DESKTOP;
    if (!url) { useProcedural(); return; }
    if (url === currentUrl && mode === "image") return;
    const img = new Image();
    img.onload = function () {
      mode = "image"; currentUrl = url;
      bg.style.backgroundImage = 'url("' + url + '")';
      bg.classList.add("has-image");
    };
    img.onerror = function () { if (mode !== "image") useProcedural(); };
    img.src = url;
  }

  function onResize() {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(function () {
      if (mode === "procedural") drawScene();
    }, 150);
  }

  drawScene();
  pickImage();
  window.addEventListener("resize", onResize);
  if (portraitMQ.addEventListener) portraitMQ.addEventListener("change", pickImage);
  else if (portraitMQ.addListener) portraitMQ.addListener(pickImage);
})();
