// ---------------------------------------------------------------
// background.js
// 1) assets/bg-mobile.jpg (9:16) / assets/bg-desktop.jpg (16:9) varsa onu kullanir
//    (ekrana gore secilir, background-size: cover ile her cihaza oturur).
// 2) Dosyalar yoksa: kodla cizilen yilbasi gece manzarasi (gecici arkaplan).
//    Sahne: aurora, samanyolu, yildizlar, ay, daglar, sisli tepeler, karli
//    cam ormani, isikli tomruk kulube, susli agac, hediyeler, on plan kari.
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

  // ================== yardimcilar ==================
  function rng(seed) {
    return function () {
      seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  const TAU = Math.PI * 2;

  // yumusak isik lekesi (rgb = "r,g,b")
  function glow(g, x, y, r, rgb, a) {
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, "rgba(" + rgb + "," + a + ")");
    gr.addColorStop(0.45, "rgba(" + rgb + "," + (a * 0.35) + ")");
    gr.addColorStop(1, "rgba(" + rgb + ",0)");
    g.fillStyle = gr;
    g.fillRect(x - r, y - r, r * 2, r * 2);
  }

  // orta nokta kaydirma ile dogal dag/tepe profili (0..1)
  function profile(R, n, rough) {
    const p = new Array(n + 1);
    for (let i = 0; i <= n; i++) p[i] = 0;
    p[0] = R(); p[n] = R();
    let step = n, amp = 1;
    while (step > 1) {
      const half = step >> 1;
      for (let i = half; i < n; i += step) p[i] = (p[i - half] + p[i + half]) / 2 + (R() - 0.5) * amp;
      amp *= rough; step = half;
    }
    let mn = Infinity, mx = -Infinity;
    for (let i = 0; i <= n; i++) { if (p[i] < mn) mn = p[i]; if (p[i] > mx) mx = p[i]; }
    for (let i = 0; i <= n; i++) p[i] = (p[i] - mn) / ((mx - mn) || 1);
    return p;
  }

  function fogBand(g, w, y, thick, rgb, a) {
    const gr = g.createLinearGradient(0, y - thick, 0, y + thick * 0.8);
    gr.addColorStop(0, "rgba(" + rgb + ",0)");
    gr.addColorStop(0.55, "rgba(" + rgb + "," + a + ")");
    gr.addColorStop(1, "rgba(" + rgb + ",0)");
    g.fillStyle = gr;
    g.fillRect(0, y - thick, w, thick * 1.8);
  }

  function star5(g, x, y, r, rot) {
    g.beginPath();
    for (let i = 0; i < 10; i++) {
      const rr = i % 2 === 0 ? r : r * 0.45, a = rot + i * Math.PI / 5 - Math.PI / 2;
      if (i === 0) g.moveTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
      else g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
    }
    g.closePath(); g.fill();
  }

  // ================== gokyuzu parcalari ==================
  function auroraRibbon(g, w, h, S, o) {
    const R = rng(o.seed);
    const ph1 = R() * TAU, ph2 = R() * TAU, ph3 = R() * TAU;
    const steps = Math.ceil(w / 6) + 2;
    const bottom = [], top = [];
    for (let i = 0; i <= steps; i++) {
      const x = -10 + i * (w + 20) / steps, u = x / w;
      const yb = o.y * h + Math.sin(u * 3.2 + ph1) * h * o.amp + Math.sin(u * 7.1 + ph2) * h * o.amp * 0.35;
      const hh = S * o.hgt * (0.65 + 0.35 * Math.sin(u * 5.3 + ph3)) * (0.55 + 0.45 * Math.sin(u * 2.1 + ph1 + 1));
      bottom.push([x, yb]);
      top.push([x + Math.sin(u * 9 + ph2) * S * 0.03, yb - Math.max(hh, S * 0.05)]);
    }
    g.save();
    g.globalCompositeOperation = "lighter";
    for (let i = 0; i <= steps; i++) {
      const b = bottom[i], t = top[i];
      const a = o.alpha * (0.35 + 0.65 * Math.abs(Math.sin(i * 0.37 + ph1))) * (0.6 + 0.4 * R());
      const gr = g.createLinearGradient(0, t[1], 0, b[1]);
      gr.addColorStop(0, "rgba(" + o.c1 + ",0)");
      gr.addColorStop(0.55, "rgba(" + o.c0 + "," + (a * 0.55) + ")");
      gr.addColorStop(1, "rgba(" + o.c0 + "," + a + ")");
      g.fillStyle = gr;
      g.fillRect(b[0] - 3, t[1], 8, b[1] - t[1]);
    }
    g.strokeStyle = "rgba(" + o.c0 + "," + (o.alpha * 0.9) + ")";
    g.lineWidth = Math.max(1.5, S * 0.006);
    g.beginPath();
    for (let i = 0; i <= steps; i++) { if (i === 0) g.moveTo(bottom[i][0], bottom[i][1]); else g.lineTo(bottom[i][0], bottom[i][1]); }
    g.stroke();
    g.restore();
  }

  function milkyWay(g, w, h, S, R, portrait) {
    g.save();
    g.translate(w * 0.42, h * 0.27);
    g.rotate(portrait ? -0.95 : -0.38);
    const L = Math.hypot(w, h) * 0.9, T = S * 0.30;
    let gr = g.createLinearGradient(0, -T, 0, T);
    gr.addColorStop(0, "rgba(170,190,255,0)");
    gr.addColorStop(0.5, "rgba(190,205,255,0.12)");
    gr.addColorStop(1, "rgba(170,190,255,0)");
    g.fillStyle = gr; g.fillRect(-L, -T, L * 2, T * 2);
    gr = g.createLinearGradient(0, -T * 0.4, 0, T * 0.4);
    gr.addColorStop(0, "rgba(255,225,200,0)");
    gr.addColorStop(0.5, "rgba(255,230,205,0.07)");
    gr.addColorStop(1, "rgba(255,225,200,0)");
    g.fillStyle = gr; g.fillRect(-L, -T * 0.4, L * 2, T * 0.8);
    const n = Math.round(L * T / 240);
    for (let i = 0; i < n; i++) {
      const x = (R() - 0.5) * 2 * L, y = (R() + R() + R() - 1.5) / 1.5 * T * 0.8;
      g.globalAlpha = 0.12 + R() * 0.5;
      g.fillStyle = "#fff";
      g.fillRect(x, y, 0.6 + R() * 0.8, 0.6 + R() * 0.8);
    }
    g.globalAlpha = 1;
    g.restore();
  }

  function stars(g, w, h, S, R, horizon) {
    const n = Math.round(w * h / 4200);
    for (let i = 0; i < n; i++) {
      const x = R() * w, y = Math.pow(R(), 1.2) * horizon, r = R() * 0.85 + 0.2;
      const fade = 1 - (y / horizon) * 0.55, k = R();
      g.globalAlpha = (0.22 + R() * 0.7) * fade;
      g.fillStyle = k > 0.9 ? "#ffd9a0" : (k > 0.78 ? "#bcd4ff" : "#ffffff");
      g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill();
    }
    g.globalAlpha = 1;
    g.save();
    g.globalCompositeOperation = "lighter";
    const m = Math.round(w * h / 42000) + 8;
    for (let i = 0; i < m; i++) {
      const x = R() * w, y = R() * horizon * 0.9, r = S * (0.003 + R() * 0.004);
      glow(g, x, y, r * 6, "200,220,255", 0.32);
      g.fillStyle = "rgba(255,255,255,0.95)";
      g.beginPath(); g.arc(x, y, Math.max(0.7, r * 0.45), 0, TAU); g.fill();
    }
    for (let i = 0; i < 6; i++) {
      const x = R() * w, y = R() * horizon * 0.8, len = S * (0.018 + R() * 0.02);
      glow(g, x, y, len * 1.8, "255,240,210", 0.4);
      g.strokeStyle = "rgba(255,255,255,0.75)"; g.lineWidth = 1;
      g.beginPath(); g.moveTo(x - len, y); g.lineTo(x + len, y); g.moveTo(x, y - len); g.lineTo(x, y + len); g.stroke();
      g.strokeStyle = "rgba(255,255,255,0.35)";
      g.beginPath(); g.moveTo(x - len * 0.5, y - len * 0.5); g.lineTo(x + len * 0.5, y + len * 0.5);
      g.moveTo(x + len * 0.5, y - len * 0.5); g.lineTo(x - len * 0.5, y + len * 0.5); g.stroke();
    }
    g.restore();
  }

  function shootingStar(g, x, y, len) {
    const ang = Math.PI * 0.78, ex = x + Math.cos(ang) * len, ey = y + Math.sin(ang) * len;
    g.save();
    g.globalCompositeOperation = "lighter";
    const gr = g.createLinearGradient(x, y, ex, ey);
    gr.addColorStop(0, "rgba(255,255,255,0.95)"); gr.addColorStop(1, "rgba(180,210,255,0)");
    g.strokeStyle = gr; g.lineWidth = Math.max(1.2, len * 0.012); g.lineCap = "round";
    g.beginPath(); g.moveTo(x, y); g.lineTo(ex, ey); g.stroke();
    glow(g, x, y, len * 0.09, "255,255,255", 0.8);
    g.restore();
  }

  function moon(g, mx, my, mr, R) {
    g.save();
    g.globalCompositeOperation = "lighter";
    glow(g, mx, my, mr * 8, "150,185,255", 0.15);
    glow(g, mx, my, mr * 3.6, "215,230,255", 0.2);
    glow(g, mx, my, mr * 1.9, "255,248,225", 0.3);
    g.restore();
    g.strokeStyle = "rgba(200,220,255,0.06)"; g.lineWidth = mr * 0.45;
    g.beginPath(); g.arc(mx, my, mr * 2.5, 0, TAU); g.stroke();
    g.save();
    g.beginPath(); g.arc(mx, my, mr, 0, TAU); g.clip();
    const d = g.createRadialGradient(mx - mr * 0.3, my - mr * 0.3, mr * 0.1, mx, my, mr);
    d.addColorStop(0, "#fffcec"); d.addColorStop(0.7, "#f3ebc9"); d.addColorStop(1, "#d6cca4");
    g.fillStyle = d; g.fillRect(mx - mr, my - mr, mr * 2, mr * 2);
    g.fillStyle = "rgba(150,140,110,0.26)";
    [[-0.35, -0.25, 0.34], [0.18, -0.42, 0.22], [0.32, 0.12, 0.3], [-0.15, 0.32, 0.26], [-0.55, 0.12, 0.14]].forEach(function (b) {
      g.beginPath(); g.ellipse(mx + b[0] * mr, my + b[1] * mr, b[2] * mr, b[2] * mr * 0.8, R() * 3, 0, TAU); g.fill();
    });
    for (let i = 0; i < 16; i++) {
      const a = R() * TAU, dist = Math.sqrt(R()) * mr * 0.85, r = mr * (0.025 + R() * 0.05);
      const cx = mx + Math.cos(a) * dist, cy = my + Math.sin(a) * dist;
      g.fillStyle = "rgba(255,255,240,0.10)"; g.beginPath(); g.arc(cx + r * 0.25, cy + r * 0.25, r, 0, TAU); g.fill();
      g.strokeStyle = "rgba(120,110,85,0.22)"; g.lineWidth = Math.max(0.6, r * 0.25);
      g.beginPath(); g.arc(cx, cy, r, 0, TAU); g.stroke();
    }
    const ld = g.createRadialGradient(mx, my, mr * 0.6, mx, my, mr);
    ld.addColorStop(0, "rgba(0,0,0,0)"); ld.addColorStop(1, "rgba(60,50,30,0.28)");
    g.fillStyle = ld; g.fillRect(mx - mr, my - mr, mr * 2, mr * 2);
    g.restore();
  }

  // ================== arazi ==================
  // Dag/tepe katmani. Doner: x -> y(px) fonksiyonu
  function ridgeLayer(g, w, h, S, R, o) {
    const n = 256, p = profile(R, n, o.rough), xs = [], ys = [];
    for (let i = 0; i <= n; i++) {
      xs.push(-0.05 * w + i / n * 1.1 * w);
      ys.push(h * o.base - p[i] * h * o.amp);
    }
    let ymin = Infinity;
    for (let i = 0; i <= n; i++) if (ys[i] < ymin) ymin = ys[i];
    function trace() {
      g.beginPath(); g.moveTo(xs[0], h + 4);
      for (let i = 0; i <= n; i++) g.lineTo(xs[i], ys[i]);
      g.lineTo(xs[n], h + 4); g.closePath();
    }
    const gr = g.createLinearGradient(0, ymin, 0, h * o.base + h * 0.06);
    gr.addColorStop(0, o.top); gr.addColorStop(1, o.bot);
    g.fillStyle = gr; trace(); g.fill();

    if (o.snow) {
      const sg = g.createLinearGradient(0, ymin, 0, ymin + h * o.amp * 0.6);
      sg.addColorStop(0, "rgba(238,245,255,0.88)");
      sg.addColorStop(0.45, "rgba(200,218,250,0.38)");
      sg.addColorStop(1, "rgba(200,218,250,0)");
      g.fillStyle = sg; trace(); g.fill();
    }
    if (o.facets) {
      g.save(); trace(); g.clip();
      for (let i = 6; i < n - 6; i++) {
        let isPeak = true;
        for (let k = -5; k <= 5; k++) if (ys[i + k] < ys[i]) { isPeak = false; break; }
        if (!isPeak) continue;
        const j = i - 10 < 0 ? 0 : i - 10, k2 = i + 10 > n ? n : i + 10;
        g.fillStyle = "rgba(8,16,56,0.24)";
        g.beginPath(); g.moveTo(xs[i], ys[i]); g.lineTo(xs[j], ys[j]); g.lineTo(xs[i], ys[j]); g.closePath(); g.fill();
        g.fillStyle = "rgba(235,243,255,0.11)";
        g.beginPath(); g.moveTo(xs[i], ys[i]); g.lineTo(xs[k2], ys[k2]); g.lineTo(xs[i], ys[k2]); g.closePath(); g.fill();
      }
      g.restore();
    }
    if (o.rim) {
      g.strokeStyle = o.rim; g.lineWidth = Math.max(1, S * 0.0016); g.lineJoin = "round";
      g.beginPath();
      for (let i = 0; i <= n; i++) { if (i === 0) g.moveTo(xs[0], ys[0]); else g.lineTo(xs[i], ys[i]); }
      g.stroke();
    }
    return function (x) {
      const t = clamp((x - xs[0]) / (xs[n] - xs[0]), 0, 1) * n, i = Math.min(n - 1, Math.floor(t)), f = t - i;
      return ys[i] * (1 - f) + ys[i + 1] * f;
    };
  }

  // karli cam: egik dallar, isikli yan, her katta kar
  function pine(g, x, y, s, col, lit, snow, tiers) {
    tiers = tiers || 4;
    const step = 0.66 / (tiers - 1), dhw = 0.186 / (tiers - 1), th = s * step * 1.55;
    g.fillStyle = col; g.fillRect(x - s * 0.03, y - s * 0.14, s * 0.06, s * 0.16);
    for (let k = 0; k < tiers; k++) {
      const ty = y - s * (0.2 + k * step), hw = s * (0.36 - k * dhw), ay = ty - th;
      g.fillStyle = col; g.beginPath(); g.moveTo(x, ay); g.lineTo(x + hw, ty);
      g.quadraticCurveTo(x, ty + th * 0.14, x - hw, ty); g.closePath(); g.fill();
      if (lit) {
        g.fillStyle = lit; g.globalAlpha = 0.55; g.beginPath(); g.moveTo(x, ay); g.lineTo(x + hw, ty);
        g.quadraticCurveTo(x + hw * 0.5, ty + th * 0.08, x, ty + th * 0.04); g.closePath(); g.fill(); g.globalAlpha = 1;
      }
      if (snow) {
        g.fillStyle = snow; g.globalAlpha = 0.9; g.beginPath(); g.moveTo(x, ay); g.lineTo(x + hw * 0.58, ty - th * 0.42);
        g.quadraticCurveTo(x + hw * 0.1, ty - th * 0.30, x - hw * 0.2, ty - th * 0.36);
        g.quadraticCurveTo(x - hw * 0.4, ty - th * 0.40, x - hw * 0.58, ty - th * 0.42); g.closePath(); g.fill(); g.globalAlpha = 1;
      }
    }
  }

  function forest(g, w, S, R, fn, o) {
    const trees = [], clumps = Math.max(3, Math.round(o.count / 7)), centers = [];
    for (let i = 0; i < clumps; i++) centers.push(R() * w);
    for (let i = 0; i < o.count; i++) {
      const c = centers[(R() * clumps) | 0];
      let x = c + (R() + R() - 1) * S * o.spread;
      if (x < -0.03 * w || x > 1.03 * w) x = R() * w;
      if (o.skip && o.skip(x)) continue;
      trees.push({ x: x, y: fn(x) + S * 0.004, s: S * o.size * (0.65 + R() * 0.7) });
    }
    trees.sort(function (a, b) { return a.y - b.y; });
    trees.forEach(function (t) { pine(g, t.x, t.y, t.s, o.col, o.lit, o.snow, o.tiers); });
  }

  // ================== kulube, susli agac, hediyeler ==================
  const BULBS = ["255,70,70", "255,210,90", "90,200,255", "110,255,140", "255,130,220"];

  function windowPane(g, x, y, ww, wh, cw) {
    g.save(); g.globalCompositeOperation = "lighter";
    glow(g, x + ww / 2, y + wh / 2, cw * 0.55, "255,170,70", 0.5);
    g.restore();
    const gr = g.createLinearGradient(0, y, 0, y + wh);
    gr.addColorStop(0, "#fff0b0"); gr.addColorStop(1, "#ff9a3a");
    g.fillStyle = gr; g.fillRect(x, y, ww, wh);
    g.fillStyle = "rgba(190,70,25,0.35)";
    g.fillRect(x, y, ww * 0.16, wh); g.fillRect(x + ww * 0.84, y, ww * 0.16, wh);
    const lw = cw * 0.014;
    g.fillStyle = "#24140d";
    g.fillRect(x + ww / 2 - lw / 2, y, lw, wh); g.fillRect(x, y + wh / 2 - lw / 2, ww, lw);
    g.strokeStyle = "#1b0f0a"; g.lineWidth = cw * 0.02; g.strokeRect(x, y, ww, wh);
    g.fillStyle = "#e8f1ff"; g.fillRect(x - cw * 0.014, y + wh, ww + cw * 0.028, cw * 0.024);
  }

  function cabin(g, cx, cy, cw, R) {
    const bh = cw * 0.62, rh = cw * 0.52, x0 = cx - cw / 2, x1 = cx + cw / 2, y0 = cy - bh;
    // karin uzerine dusen sicak isik
    g.save(); g.translate(cx, cy + cw * 0.05); g.scale(1, 0.24);
    const sp = g.createRadialGradient(0, 0, 0, 0, 0, cw * 1.3);
    sp.addColorStop(0, "rgba(255,190,90,0.52)"); sp.addColorStop(1, "rgba(255,190,90,0)");
    g.fillStyle = sp; g.fillRect(-cw * 1.3, -cw * 1.3, cw * 2.6, cw * 2.6);
    g.restore();
    g.fillStyle = "rgba(8,14,40,0.42)";
    g.beginPath(); g.ellipse(cx, cy + cw * 0.008, cw * 0.62, cw * 0.04, 0, 0, TAU); g.fill();

    // govde + tomruklar
    const bgr = g.createLinearGradient(x0, 0, x1, 0);
    bgr.addColorStop(0, "#24150f"); bgr.addColorStop(1, "#4b2f1e");
    g.fillStyle = bgr; g.fillRect(x0, y0, cw, bh);
    const rows = 7, rg = bh / rows;
    for (let j = 0; j < rows; j++) {
      const yy = y0 + j * rg;
      g.fillStyle = "rgba(255,190,130,0.07)"; g.fillRect(x0, yy + rg * 0.1, cw, rg * 0.18);
      g.fillStyle = "rgba(0,0,0,0.32)"; g.fillRect(x0, yy + rg * 0.92, cw, rg * 0.1);
    }
    for (let j = 0; j < rows; j++) {
      const yy = y0 + (j + 0.5) * rg, rr = rg * 0.52;
      [x0, x1].forEach(function (ex) {
        g.fillStyle = j % 2 ? "#5d3b26" : "#4f3220";
        g.beginPath(); g.arc(ex, yy, rr, 0, TAU); g.fill();
        g.strokeStyle = "rgba(0,0,0,0.4)"; g.lineWidth = Math.max(0.8, cw * 0.006);
        g.beginPath(); g.arc(ex, yy, rr * 0.55, 0, TAU); g.stroke();
      });
    }

    // kapi
    const dw = cw * 0.2, dh = bh * 0.74, dx = cx - dw / 2, dy = cy - dh;
    const dgr = g.createLinearGradient(dx, 0, dx + dw, 0);
    dgr.addColorStop(0, "#2a190d"); dgr.addColorStop(1, "#44291a");
    g.fillStyle = dgr; g.fillRect(dx, dy, dw, dh);
    g.strokeStyle = "rgba(0,0,0,0.4)"; g.lineWidth = Math.max(0.8, cw * 0.006);
    for (let i = 1; i < 4; i++) { g.beginPath(); g.moveTo(dx + dw * i / 4, dy); g.lineTo(dx + dw * i / 4, dy + dh); g.stroke(); }
    g.strokeStyle = "#1b0f0a"; g.lineWidth = cw * 0.018; g.strokeRect(dx, dy, dw, dh);
    g.fillStyle = "#e0b552"; g.beginPath(); g.arc(dx + dw * 0.82, dy + dh * 0.55, cw * 0.011, 0, TAU); g.fill();
    // celenk
    const wx = cx, wy = dy + dh * 0.32, wr = cw * 0.052;
    g.strokeStyle = "#1f6b34"; g.lineWidth = cw * 0.024; g.beginPath(); g.arc(wx, wy, wr, 0, TAU); g.stroke();
    g.strokeStyle = "#2f8f48"; g.lineWidth = cw * 0.01; g.beginPath(); g.arc(wx, wy, wr, 0.3, 3.4); g.stroke();
    g.fillStyle = "#e03a3a";
    for (let i = 0; i < 6; i++) { g.beginPath(); g.arc(wx + Math.cos(i * 1.05) * wr, wy + Math.sin(i * 1.05) * wr, cw * 0.0085, 0, TAU); g.fill(); }
    g.beginPath(); g.arc(wx - cw * 0.012, wy + wr, cw * 0.012, 0, TAU); g.fill();
    g.beginPath(); g.arc(wx + cw * 0.012, wy + wr, cw * 0.012, 0, TAU); g.fill();
    g.save(); g.globalCompositeOperation = "lighter"; glow(g, cx, dy - cw * 0.045, cw * 0.22, "255,190,100", 0.4); g.restore();
    g.fillStyle = "#ffe9a8"; g.beginPath(); g.arc(cx, dy - cw * 0.045, cw * 0.012, 0, TAU); g.fill();

    // pencereler
    const ww = cw * 0.2, wh = bh * 0.44, wy2 = cy - bh * 0.7;
    windowPane(g, cx - cw * 0.38, wy2, ww, wh, cw);
    windowPane(g, cx + cw * 0.18, wy2, ww, wh, cw);

    // cati
    const ex = cw * 0.14;
    const A = [x0 - ex, y0 + cw * 0.02], B = [cx, y0 - rh], Cp = [x1 + ex, y0 + cw * 0.02];
    function roofY(x) {
      return x <= B[0] ? A[1] + (B[1] - A[1]) * (x - A[0]) / (B[0] - A[0]) : B[1] + (Cp[1] - B[1]) * (x - B[0]) / (Cp[0] - B[0]);
    }
    g.fillStyle = "#3a2316"; g.beginPath(); g.moveTo(x0, y0); g.lineTo(cx, y0 - rh * 0.9); g.lineTo(x1, y0); g.closePath(); g.fill();
    g.strokeStyle = "rgba(0,0,0,0.26)"; g.lineWidth = Math.max(0.8, cw * 0.005);
    for (let i = 1; i < 12; i++) {
      const bx = x0 + cw * i / 12, half = 1 - Math.abs((bx - cx) / (cw / 2));
      g.beginPath(); g.moveTo(bx, y0); g.lineTo(bx, y0 - rh * 0.9 * half); g.stroke();
    }
    g.save(); g.globalCompositeOperation = "lighter"; glow(g, cx, y0 - rh * 0.38, cw * 0.18, "255,180,80", 0.55); g.restore();
    g.fillStyle = "#ffd98a"; g.beginPath(); g.arc(cx, y0 - rh * 0.38, cw * 0.05, 0, TAU); g.fill();
    g.strokeStyle = "#1b0f0a"; g.lineWidth = cw * 0.014; g.beginPath(); g.arc(cx, y0 - rh * 0.38, cw * 0.05, 0, TAU); g.stroke();
    g.beginPath(); g.moveTo(cx - cw * 0.05, y0 - rh * 0.38); g.lineTo(cx + cw * 0.05, y0 - rh * 0.38); g.stroke();

    g.lineCap = "butt"; g.lineJoin = "miter";
    g.strokeStyle = "#1c0f0a"; g.lineWidth = cw * 0.05;
    g.beginPath(); g.moveTo(A[0], A[1]); g.lineTo(B[0], B[1]); g.lineTo(Cp[0], Cp[1]); g.stroke();

    // baca
    const xc = cx + cw * 0.26, yr = roofY(xc), cwd = cw * 0.11, ctop = yr - rh * 0.4;
    const chg = g.createLinearGradient(xc - cwd / 2, 0, xc + cwd / 2, 0);
    chg.addColorStop(0, "#3c2c2c"); chg.addColorStop(1, "#6d5555");
    g.fillStyle = chg; g.fillRect(xc - cwd / 2, ctop, cwd, yr - ctop + cw * 0.03);
    g.strokeStyle = "rgba(0,0,0,0.3)"; g.lineWidth = Math.max(0.8, cw * 0.005);
    for (let i = 1; i < 5; i++) { const ly = ctop + (yr - ctop) * i / 5; g.beginPath(); g.moveTo(xc - cwd / 2, ly); g.lineTo(xc + cwd / 2, ly); g.stroke(); }
    g.fillStyle = "#2c2020"; g.fillRect(xc - cwd / 2 - cw * 0.012, ctop - cw * 0.022, cwd + cw * 0.024, cw * 0.028);
    g.fillStyle = "#f4f8ff"; g.beginPath();
    g.ellipse(xc, ctop - cw * 0.026, cwd / 2 + cw * 0.016, cw * 0.022, 0, Math.PI, TAU); g.fill();

    // cati kari (kalin, kabarik)
    g.lineCap = "round"; g.lineJoin = "round";
    const sgr = g.createLinearGradient(A[0], 0, Cp[0], 0);
    sgr.addColorStop(0, "#bcd1f2"); sgr.addColorStop(1, "#ffffff");
    g.strokeStyle = sgr; g.lineWidth = cw * 0.11;
    g.beginPath(); g.moveTo(A[0], A[1] - cw * 0.035); g.lineTo(B[0], B[1] - cw * 0.035); g.lineTo(Cp[0], Cp[1] - cw * 0.035); g.stroke();
    g.strokeStyle = "rgba(255,255,255,0.9)"; g.lineWidth = cw * 0.038;
    g.beginPath(); g.moveTo(A[0], A[1] - cw * 0.06); g.lineTo(B[0], B[1] - cw * 0.06); g.lineTo(Cp[0], Cp[1] - cw * 0.06); g.stroke();
    g.fillStyle = "#f6faff";
    for (let t = 0.05; t < 1; t += 0.11) {
      const px = A[0] + (B[0] - A[0]) * t, py = roofY(px);
      g.beginPath(); g.arc(px, py - cw * 0.05, cw * (0.03 + R() * 0.018), 0, TAU); g.fill();
      const qx = B[0] + (Cp[0] - B[0]) * t, qy = roofY(qx);
      g.beginPath(); g.arc(qx, qy - cw * 0.05, cw * (0.03 + R() * 0.018), 0, TAU); g.fill();
    }

    // sarkitlar
    g.fillStyle = "rgba(208,230,255,0.88)";
    for (let px = A[0] + cw * 0.03; px < Cp[0]; px += cw * 0.052) {
      if (R() < 0.35) continue;
      const py = roofY(px) + cw * 0.032, len = cw * (0.015 + R() * 0.05);
      g.beginPath(); g.moveTo(px - cw * 0.0075, py); g.lineTo(px + cw * 0.0075, py); g.lineTo(px, py + len); g.closePath(); g.fill();
    }

    // isik dizisi
    let bi = 0;
    for (let px = A[0] + cw * 0.04; px < Cp[0] - cw * 0.02; px += cw * 0.07, bi++) {
      const sag = Math.sin(((px - A[0]) % (cw * 0.07)) / (cw * 0.07) * Math.PI) * cw * 0.008;
      const py = roofY(px) + cw * 0.07 + sag, rgb = BULBS[bi % BULBS.length];
      g.save(); g.globalCompositeOperation = "lighter"; glow(g, px, py, cw * 0.05, rgb, 0.55); g.restore();
      g.fillStyle = "rgb(" + rgb + ")"; g.beginPath(); g.arc(px, py, cw * 0.0105, 0, TAU); g.fill();
    }

    // duman
    const sx = xc, sy = ctop - cw * 0.06;
    for (let k = 0; k < 8; k++) {
      g.save(); g.globalCompositeOperation = "source-over";
      glow(g, sx - k * cw * 0.045 + Math.sin(k * 1.3) * cw * 0.015, sy - k * cw * 0.085, cw * (0.05 + k * 0.022), "208,220,248", 0.34 * (1 - k / 8));
      g.restore();
    }

    // patika
    for (let k = 0; k < 9; k++) {
      const t = k / 8, px = cx + Math.sin(t * 2.2) * cw * 0.14 + t * cw * 0.2, py = cy + cw * 0.04 + t * cw * 0.36, rx = cw * (0.1 + t * 0.14);
      g.fillStyle = "rgba(105,138,200,0.34)"; g.beginPath(); g.ellipse(px, py, rx, rx * 0.22, 0, 0, TAU); g.fill();
      g.fillStyle = "rgba(255,255,255,0.10)"; g.beginPath(); g.ellipse(px, py - rx * 0.05, rx * 0.8, rx * 0.12, 0, 0, TAU); g.fill();
    }
  }

  function xmasTree(g, x, y, s, R) {
    const tiers = 5, step = 0.66 / (tiers - 1), dhw = 0.186 / (tiers - 1), th = s * step * 1.55;
    pine(g, x, y, s, "#0c3526", "#1b6a44", "#dce9ff", tiers);
    g.save(); g.globalCompositeOperation = "lighter";
    for (let i = 0; i < 38; i++) {
      const k = (R() * tiers) | 0, ty = y - s * (0.2 + k * step), hw = s * (0.36 - k * dhw);
      const u = 0.25 + R() * 0.75, v = (R() * 2 - 1) * u;
      const px = x + v * hw * 0.9, py = (ty - th) + u * th, rgb = BULBS[i % BULBS.length];
      glow(g, px, py, s * 0.055, rgb, 0.6);
      g.fillStyle = "rgb(" + rgb + ")"; g.beginPath(); g.arc(px, py, s * 0.0105, 0, TAU); g.fill();
    }
    const topY = y - s * (0.2 + (tiers - 1) * step) - th;
    glow(g, x, topY, s * 0.4, "255,215,100", 0.5);
    g.restore();
    g.fillStyle = "#ffd860"; star5(g, x, topY, s * 0.07, 0);
  }

  function gift(g, x, y, w, h, col, rib) {
    g.fillStyle = "rgba(8,14,40,0.35)"; g.beginPath(); g.ellipse(x + w / 2, y, w * 0.7, w * 0.12, 0, 0, TAU); g.fill();
    g.fillStyle = col; g.fillRect(x, y - h, w, h);
    g.fillStyle = "rgba(255,255,255,0.14)"; g.fillRect(x + w * 0.6, y - h, w * 0.4, h);
    g.fillStyle = rib; g.fillRect(x + w * 0.44, y - h, w * 0.12, h); g.fillRect(x, y - h * 0.58, w, h * 0.12);
    g.beginPath(); g.ellipse(x + w * 0.38, y - h - w * 0.06, w * 0.14, w * 0.09, -0.5, 0, TAU); g.fill();
    g.beginPath(); g.ellipse(x + w * 0.62, y - h - w * 0.06, w * 0.14, w * 0.09, 0.5, 0, TAU); g.fill();
  }

  function snowGround(g, w, h, S, R) {
    const p = profile(R, 128, 0.35), n = 128, xs = [], ys = [];
    const base = h * 0.935, amp = h * 0.03;
    for (let i = 0; i <= n; i++) { xs.push(-0.05 * w + i / n * 1.1 * w); ys.push(base - p[i] * amp); }
    const gr = g.createLinearGradient(0, base - amp, 0, h);
    gr.addColorStop(0, "#f6faff"); gr.addColorStop(1, "#a9bfe4");
    g.fillStyle = gr; g.beginPath(); g.moveTo(xs[0], h + 4);
    for (let i = 0; i <= n; i++) g.lineTo(xs[i], ys[i]);
    g.lineTo(xs[n], h + 4); g.closePath(); g.fill();
    g.strokeStyle = "rgba(255,255,255,0.75)"; g.lineWidth = Math.max(1.5, S * 0.004); g.lineJoin = "round";
    g.beginPath(); for (let i = 0; i <= n; i++) { if (i === 0) g.moveTo(xs[i], ys[i]); else g.lineTo(xs[i], ys[i]); } g.stroke();
    g.fillStyle = "rgba(90,120,190,0.18)";
    for (let i = 0; i < 6; i++) {
      const x = R() * w, y = base + R() * (h - base) * 0.8;
      g.beginPath(); g.ellipse(x, y, S * (0.06 + R() * 0.1), S * 0.006, 0, 0, TAU); g.fill();
    }
    g.save(); g.globalCompositeOperation = "lighter";
    const cnt = Math.round(w * (h - base + amp) / 1500);
    for (let i = 0; i < cnt; i++) {
      const x = R() * w, y = base - amp * 0.4 + R() * (h - base + amp * 0.4), r = 0.5 + R() * 1.2;
      g.globalAlpha = 0.25 + R() * 0.75; g.fillStyle = "#fff";
      g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill();
      if (R() < 0.12) {
        g.strokeStyle = "rgba(255,255,255,0.6)"; g.lineWidth = 0.8;
        g.beginPath(); g.moveTo(x - r * 4, y); g.lineTo(x + r * 4, y); g.moveTo(x, y - r * 4); g.lineTo(x, y + r * 4); g.stroke();
      }
    }
    g.restore(); g.globalAlpha = 1;
  }

  function grain(g, w, h, R) {
    const t = document.createElement("canvas"); t.width = t.height = 128;
    const c = t.getContext("2d"), id = c.createImageData(128, 128);
    for (let i = 0; i < id.data.length; i += 4) {
      const v = (R() * 255) | 0;
      id.data[i] = id.data[i + 1] = id.data[i + 2] = v; id.data[i + 3] = 14;
    }
    c.putImageData(id, 0, 0);
    g.globalAlpha = 0.55; g.fillStyle = g.createPattern(t, "repeat"); g.fillRect(0, 0, w, h); g.globalAlpha = 1;
  }

  // ================== sahne ==================
  function drawScene() {
    const dpr = 1; // tablet/telefonda hafiza ve isi icin 1:1 yeterli (CSS ile buyur, yumusar)
    const w = window.innerWidth, h = window.innerHeight, S = Math.min(w, h), portrait = h > w;
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
    const g = canvas.getContext("2d");
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const R = rng(2026);

    // gokyuzu
    const sky = g.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0, "#01040f"); sky.addColorStop(0.28, "#071433"); sky.addColorStop(0.5, "#12286a");
    sky.addColorStop(0.68, "#2a4b94"); sky.addColorStop(0.8, "#486ab0"); sky.addColorStop(1, "#5b78b8");
    g.fillStyle = sky; g.fillRect(0, 0, w, h);

    milkyWay(g, w, h, S, R, portrait);
    stars(g, w, h, S, R, h * 0.62);

    // aurora: 1/4 boyutlu ara tuvalde cizilir, buyutulunca kendiliginden yumusar (filtre yok)
    const aw = Math.ceil(w / 4), ah = Math.ceil(h / 4), ac = document.createElement("canvas");
    ac.width = aw; ac.height = ah;
    const a2 = ac.getContext("2d");
    a2.scale(aw / w, ah / h);
    auroraRibbon(a2, w, h, S, { seed: 11, y: 0.31, amp: 0.045, hgt: 0.46, c0: "70,255,185", c1: "150,110,255", alpha: 0.30 });
    auroraRibbon(a2, w, h, S, { seed: 23, y: 0.22, amp: 0.035, hgt: 0.30, c0: "110,230,255", c1: "190,120,255", alpha: 0.20 });
    g.save();
    g.globalCompositeOperation = "lighter";
    g.imageSmoothingEnabled = true; g.imageSmoothingQuality = "high";
    g.drawImage(ac, 0, 0, w, h);
    g.restore();

    shootingStar(g, w * (portrait ? 0.34 : 0.3), h * 0.13, S * 0.2);
    moon(g, w * (portrait ? 0.74 : 0.8), h * 0.17, S * 0.07, R);

    // ufuk isigi
    g.save(); g.translate(w * 0.5, h * 0.63); g.scale(1, 0.32);
    g.globalCompositeOperation = "lighter";
    glow(g, 0, 0, w * 0.75, "110,140,235", 0.34);
    glow(g, -w * 0.3, 0, w * 0.35, "255,150,120", 0.12);
    g.restore();

    // uzak daglar
    ridgeLayer(g, w, h, S, R, {
      base: 0.605, amp: 0.15, rough: 0.6, top: "#5d79b8", bot: "#27397e",
      snow: true, facets: true, rim: "rgba(205,224,255,0.38)"
    });
    fogBand(g, w, h * 0.6, S * 0.12, "150,175,230", 0.2);

    // orta tepeler + orman
    const fn1 = ridgeLayer(g, w, h, S, R, { base: 0.715, amp: 0.06, rough: 0.4, top: "#7e98d0", bot: "#324c8c", rim: "rgba(205,224,255,0.3)" });
    forest(g, w, S, R, fn1, { count: Math.round(w / 24), size: 0.05, spread: 0.12, col: "#172a5c", lit: "#26427f", snow: "#a3bbea", tiers: 4 });
    fogBand(g, w, fn1(w * 0.5) + S * 0.01, S * 0.1, "160,185,235", 0.2);

    // yakin tepe + orman + kulube
    const cx = w * (portrait ? 0.3 : 0.22), cw = S * (portrait ? 0.27 : 0.16);
    const treeX = cx + cw * 0.98;
    const fn2 = ridgeLayer(g, w, h, S, R, { base: 0.815, amp: 0.05, rough: 0.4, top: "#d7e5fb", bot: "#8aa3d4", rim: "rgba(255,255,255,0.5)" });
    forest(g, w, S, R, fn2, {
      count: Math.round(w / 32), size: 0.085, spread: 0.1, col: "#0b1a40", lit: "#1c3269", snow: "#c4d6f5", tiers: 4,
      skip: function (x) { return Math.abs(x - cx) < cw * 0.9 || Math.abs(x - treeX) < cw * 0.5; }
    });
    const cy = fn2(cx) + cw * 0.012;
    cabin(g, cx, cy, cw, R);
    xmasTree(g, treeX, fn2(treeX) + cw * 0.01, cw * 1.25, R);
    gift(g, treeX - cw * 0.5, fn2(treeX) + cw * 0.05, cw * 0.14, cw * 0.11, "#c8333a", "#f0d27a");
    gift(g, treeX + cw * 0.34, fn2(treeX) + cw * 0.05, cw * 0.1, cw * 0.13, "#2d62b8", "#f4f4f4");
    gift(g, treeX + cw * 0.46, fn2(treeX) + cw * 0.06, cw * 0.12, cw * 0.08, "#2e9a58", "#f0d27a");

    // on plan kar
    snowGround(g, w, h, S, R);

    // kenarlarda cerceve agaclari
    pine(g, w * 0.01, h * 1.04, S * 0.58, "#050c22", "#14244d", "#8aa2d8", 6);
    pine(g, w * 0.995, h * 1.04, S * 0.5, "#050c22", "#14244d", "#8aa2d8", 6);

    // son rotus: ust karartma, kenar karartma, hafif dokulu grenlenme
    const tg = g.createLinearGradient(0, 0, 0, h * 0.4);
    tg.addColorStop(0, "rgba(1,3,14,0.38)"); tg.addColorStop(1, "rgba(1,3,14,0)");
    g.fillStyle = tg; g.fillRect(0, 0, w, h * 0.4);
    const vg = g.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.35, w / 2, h / 2, Math.max(w, h) * 0.85);
    vg.addColorStop(0, "rgba(0,0,0,0)"); vg.addColorStop(1, "rgba(0,0,12,0.5)");
    g.fillStyle = vg; g.fillRect(0, 0, w, h);
    grain(g, w, h, rng(7));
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

  pickImage();
  window.addEventListener("resize", onResize);
  if (portraitMQ.addEventListener) portraitMQ.addEventListener("change", pickImage);
  else if (portraitMQ.addListener) portraitMQ.addListener(pickImage);
})();
