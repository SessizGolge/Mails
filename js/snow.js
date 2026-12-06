// ---------------------------------------------------------------
// snow.js - canvas ile kar yagisi + kivilcim efekti.
// Fare/parmak konumuna gore ruzgar eser. Sekme gizliyken durur.
// window.Snow.burst(x, y, n) -> altin kivilcimlar
// ---------------------------------------------------------------
(function () {
  "use strict";
  const canvas = document.getElementById("snow");
  if (!canvas) return;
  const ctx = canvas.getContext("2d");
  const RM = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  let W = 0, H = 0, DPR = 1;
  let flakes = [], sparks = [];
  let wind = 0, windTarget = 0, last = 0, t = 0;

  function sprite(r, g, b) {
    const s = 64, c = document.createElement("canvas");
    c.width = c.height = s;
    const x = c.getContext("2d");
    const gr = x.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    gr.addColorStop(0, "rgba(" + r + "," + g + "," + b + ",1)");
    gr.addColorStop(0.4, "rgba(" + r + "," + g + "," + b + ",0.8)");
    gr.addColorStop(1, "rgba(" + r + "," + g + "," + b + ",0)");
    x.fillStyle = gr;
    x.beginPath(); x.arc(s / 2, s / 2, s / 2, 0, Math.PI * 2); x.fill();
    return c;
  }
  const SNOW = sprite(255, 255, 255);
  const GOLD = sprite(255, 214, 120);

  function newFlake(anywhere) {
    const z = Math.random();
    return {
      x: Math.random() * W,
      y: anywhere ? Math.random() * H : -10 - Math.random() * 40,
      z: z,
      r: 1.6 + z * 4.6,
      vy: 20 + z * 60,
      ph: Math.random() * 6.28,
      sw: 0.4 + Math.random() * 1.1,
      amp: 6 + z * 20,
      a: 0.35 + z * 0.55
    };
  }

  function resize() {
    DPR = Math.min(window.devicePixelRatio || 1, 2);
    W = window.innerWidth; H = window.innerHeight;
    canvas.width = Math.round(W * DPR);
    canvas.height = Math.round(H * DPR);
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    let target = Math.round(Math.min(260, Math.max(70, (W * H) / 9000)));
    if (RM) target = Math.round(target / 3);
    while (flakes.length < target) flakes.push(newFlake(true));
    if (flakes.length > target) flakes.length = target;
  }

  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000 || 0.016);
    last = now; t += dt;
    wind += (windTarget - wind) * Math.min(1, dt * 2);
    ctx.clearRect(0, 0, W, H);
    ctx.globalCompositeOperation = "source-over";
    const speed = RM ? 0.35 : 1;

    for (let i = 0; i < flakes.length; i++) {
      const f = flakes[i];
      f.y += f.vy * dt * speed;
      f.x += (wind * (0.25 + f.z) + Math.sin(f.ph + t * f.sw) * f.amp * 0.5) * dt * speed;
      if (f.y > H + 12) { flakes[i] = newFlake(false); continue; }
      if (f.x > W + 12) f.x = -12; else if (f.x < -12) f.x = W + 12;
      ctx.globalAlpha = f.a;
      const s = f.r * 2.2;
      ctx.drawImage(SNOW, f.x - s / 2, f.y - s / 2, s, s);
    }

    if (sparks.length) {
      ctx.globalCompositeOperation = "lighter";
      for (let i = sparks.length - 1; i >= 0; i--) {
        const p = sparks[i];
        p.life -= dt;
        if (p.life <= 0) { sparks.splice(i, 1); continue; }
        p.vy += 140 * dt; p.vx *= 0.99;
        p.x += p.vx * dt; p.y += p.vy * dt;
        ctx.globalAlpha = Math.max(0, p.life / p.max);
        ctx.drawImage(GOLD, p.x - p.s / 2, p.y - p.s / 2, p.s, p.s);
      }
    }
    ctx.globalAlpha = 1;
    requestAnimationFrame(frame);
  }

  function burst(x, y, n) {
    n = n || 24;
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, v = 40 + Math.random() * 220;
      const life = 0.6 + Math.random() * 0.9;
      sparks.push({ x: x, y: y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 60, life: life, max: life, s: 6 + Math.random() * 16 });
    }
    if (sparks.length > 300) sparks.splice(0, sparks.length - 300);
  }

  window.addEventListener("resize", resize);
  window.addEventListener("pointermove", function (e) {
    windTarget = (e.clientX / (W || 1) - 0.5) * 70;
  }, { passive: true });
  document.addEventListener("visibilitychange", function () { last = performance.now(); });

  resize();
  requestAnimationFrame(frame);
  window.Snow = { burst: burst };
})();
