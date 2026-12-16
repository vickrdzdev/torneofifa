/* Walkout: animación de compra y resumen del cierre del Mercado.
 * La usan la app (index.html, con el dedo: rasgar el sobre, inclinar la tarjeta) y la página que
 * graba los videos de WhatsApp (walkout/render.html, todo automático). Estilos en walkout/wo.css.
 *
 *   WalkoutFX.run(layer, data, opts)  → { skip(), stop() }
 *     data (compra): { name, pos, altPos, sm, wf, rat, pac, sho, pas, dri, def, phy, photo, price, buyer,
 *                      nation, league, club (ligas de imágenes), to: { name, logo }, squad: [{ name, rat, pos, photo }], squadMax,
 *                      priceHtml? (la app dibuja la ϝ como SVG) }
 *     data (resumen): { recap: true, label, teams: [{ name, logo, buys: [...], sells: [...] }] }
 *     opts: { interactive, sound(kind), vibrate(pattern), fwScale, onOpen(), onClose() }
 *   WalkoutFX.duration(data)        → segundos del video
 *   WalkoutFX.soundSchedule(data)   → [[segundo, efecto], ...] para el audio del video
 *   WalkoutFX.sfx(ctx, out, kind, t) / WalkoutFX.music(ctx, out, t0, len) → sonido sintetizado (sin archivos)
 */
(function () {
  "use strict";
  const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const fcNumber = n => { const a = Math.abs(n); return Number.isInteger(Math.round(a * 100) / 100) ? String(Math.round(a)) : a.toFixed(2); };
  const tier = rat => rat >= 75 ? "oro" : rat >= 65 ? "plata" : "bronce";
  const stars = n => "★★★★★".slice(0, n) + "☆☆☆☆☆".slice(0, 5 - n);

  // ---- Tiempos (segundos) ----
  // Video: el sobre sube (0–0.9), se rasga solo (1.0–1.9), destello (+0.25) y se abre (+0.5).
  const INTRO = { tearStart: 1.0, tearEnd: 1.9 };
  const OPEN_FLASH = 0.25, OPEN_REVEAL = 0.5;
  // Desde que se abre el sobre.
  const T = { nation: 0.9, league: 2.0, pos: 3.1, foot: 4.2, transfer: 5.3, rat: 6.9, card: 8.5 };
  // Desde que aparece la tarjeta: recorrido de cámara, plantilla, vuelo al lugar, contador y fin del video.
  const C = { cam: 0.9, squad: 3.7, fly: 4.1, count: 4.9, end: 7.1 };
  // Resumen: título, cada equipo y cierre.
  const R = { intro: 2.4, team: 3.4, outro: 2.6 };
  const openAt = () => INTRO.tearEnd + OPEN_REVEAL;

  function duration(data) {
    if (data.recap) return R.intro + R.team * data.teams.length + R.outro;
    return openAt() + T.card + C.end;
  }
  function soundSchedule(data) {
    const ev = [[0.02, "rise"]];
    if (data.recap) {
      data.teams.forEach((_, i) => ev.push([R.intro + R.team * i, "hit"]));
      ev.push([R.intro + R.team * data.teams.length, "reveal"]);
      return ev;
    }
    ev.push([INTRO.tearStart, "tear"], [INTRO.tearEnd, "hit"], [INTRO.tearEnd + OPEN_FLASH, "open"]);
    const o = openAt();
    ["nation", "league", "pos", "foot", "transfer"].forEach(k => ev.push([o + T[k], "hit"]));
    ev.push([o + T.rat, "rise"]);
    for (let t = o + T.rat; t < o + T.rat + 1.1; t += 0.04) if (Math.random() < 0.35) ev.push([t, "tick"]);
    const c = o + T.card;
    ev.push([c, "reveal"], [c + C.fly, "whoosh"], [c + C.count, "hit"]);
    return ev;
  }

  // ---- Sonido sintetizado ----
  function tone(a, out, freq, t, dur, type, vol, slideTo) {
    const o = a.createOscillator(), g = a.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.03); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(out); o.start(t); o.stop(t + dur + 0.05);
  }
  function noise(a, out, t, dur, vol, from, to) {
    const n = Math.max(1, Math.floor(a.sampleRate * dur)), buf = a.createBuffer(1, n, a.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
    const src = a.createBufferSource(), f = a.createBiquadFilter(), g = a.createGain();
    src.buffer = buf; f.type = "bandpass"; f.Q.value = 1.2;
    f.frequency.setValueAtTime(from, t); f.frequency.exponentialRampToValueAtTime(to, t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + dur * 0.6); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(out); src.start(t); src.stop(t + dur);
  }
  function sfx(a, out, kind, t) {
    if (kind === "rise") { noise(a, out, t, 1.4, 0.25, 150, 1800); tone(a, out, 55, t, 1.4, "sine", 0.2, 110); }
    else if (kind === "hit") { tone(a, out, 110, t, 0.45, "sine", 0.5, 45); noise(a, out, t, 0.3, 0.2, 2500, 300); }
    else if (kind === "tick") tone(a, out, 1400, t, 0.05, "square", 0.04);
    else if (kind === "open") { noise(a, out, t, 0.6, 0.3, 600, 7000); tone(a, out, 220, t, 0.6, "triangle", 0.25, 880); }
    else if (kind === "reveal") {
      [523.3, 659.3, 784, 1046.5, 1318.5].forEach((f, i) => tone(a, out, f, t + i * 0.08, 0.9, "triangle", 0.16));
      noise(a, out, t, 0.8, 0.12, 3000, 9000);
    }
    else if (kind === "tear") noise(a, out, t, 0.9, 0.22, 1500, 4500);           // rasgado del sobre (video)
    else if (kind === "scratch") noise(a, out, t, 0.09, 0.16, 2200, 3800);      // un tramo del rasgado (con el dedo)
    else if (kind === "whoosh") noise(a, out, t, 0.55, 0.22, 300, 3000);        // la tarjeta vuela a la plantilla
  }
  // Batucada a 124 bpm (surdo, caja, tamborim y agogó) con silbatazos al arrancar.
  function music(a, out, t0, len) {
    const s16 = 60 / 124 / 4, end = t0 + len;
    const n = Math.floor(a.sampleRate * 0.5), nb = a.createBuffer(1, n, a.sampleRate), nd = nb.getChannelData(0);
    for (let i = 0; i < n; i++) nd[i] = Math.random() * 2 - 1;
    const env = (g, t, v, att, dec) => { g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(v, t + att); g.gain.exponentialRampToValueAtTime(0.0001, t + att + dec); };
    const osc = (type, f, t, v, att, dec, f2) => {
      const o = a.createOscillator(), g = a.createGain();
      o.type = type; o.frequency.setValueAtTime(f, t); if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + att + dec);
      env(g, t, v, att, dec); o.connect(g).connect(out); o.start(t); o.stop(t + att + dec + 0.05);
    };
    const hiss = (t, v, dec, fq) => {
      const s = a.createBufferSource(), f = a.createBiquadFilter(), g = a.createGain();
      s.buffer = nb; f.type = "highpass"; f.frequency.value = fq; env(g, t, v, 0.003, dec);
      s.connect(f).connect(g).connect(out); s.start(t); s.stop(t + dec + 0.05);
    };
    const whistle = (t, dur) => {
      const o = a.createOscillator(), lfo = a.createOscillator(), lg = a.createGain(), g = a.createGain();
      o.frequency.value = 2900; lfo.frequency.value = 26; lg.gain.value = 160; lfo.connect(lg).connect(o.frequency);
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.07, t + 0.02);
      g.gain.setValueAtTime(0.07, t + dur - 0.03); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g).connect(out); o.start(t); lfo.start(t); o.stop(t + dur + 0.05); lfo.stop(t + dur + 0.05);
    };
    for (let i = 0; t0 + i * s16 < end - 0.2; i++) {
      const t = t0 + i * s16, p = i % 8, q = i % 16;
      if (p === 0) osc("sine", 95, t, 0.3, 0.005, 0.3, 50);
      if (p === 4) osc("sine", 80, t, 0.5, 0.005, 0.4, 42);
      hiss(t, [0.07, 0.025, 0.04, 0.025][i % 4] * (p === 4 ? 1.4 : 1), 0.06, 2600);
      if (p === 0 || p === 3 || p === 6) osc("square", 1150, t, 0.025, 0.002, 0.05);
      if (q === 0 || q === 8) osc("triangle", 1320, t, 0.05, 0.003, 0.16);
      if (q === 2 || q === 10 || q === 11) osc("triangle", 990, t, 0.05, 0.003, 0.16);
    }
    whistle(t0 + 0.05, 0.11); whistle(t0 + 0.24, 0.11); whistle(t0 + 0.43, 0.42);
  }

  // ---- Piezas ----
  // Imagen con respaldo: si no hay o no carga, se ve el ícono.
  const imgOr = (url, cls, fb) => url
    ? `<img class="${cls}" src="${esc(url)}" alt="" referrerpolicy="no-referrer" onerror="this.hidden=true;this.nextElementSibling.hidden=false">${fb.replace(">", " hidden>")}`
    : fb;
  const img = (url, cls) => url ? `<img class="${cls || ""}" src="${esc(url)}" alt="" referrerpolicy="no-referrer" onerror="this.style.visibility='hidden'">` : "";
  const side = logo => `<div class="wo-tr-side">${imgOr(logo, "wo-img", `<span class="wo-tr-ph">⚽</span>`)}</div>`;
  const PACK = `<div class="wo-pack"><div class="wo-pack-body"><div class="wo-pack-holo"></div>
      <div class="wo-pack-emblem">⚽</div><div class="wo-pack-name">TORNEO FIFA<small>FC 27</small></div></div>
    <div class="wo-pack-top"><div class="wo-pack-holo"></div></div><div class="wo-tear-line"></div></div>
    ${[[-30, 20, 0], [190, 60, .5], [-24, 190, .9], [196, 220, .3], [80, -30, 1.1], [150, 290, .7]].map(([x, y, d]) =>
      `<span class="wo-pack-spark" style="left:${x}px;top:${y}px;animation-delay:${d}s">✦</span>`).join("")}`;
  function mini(p, extra) {
    return `<div class="wo-mini wo-${tier(p.rat)} ${extra || ""}"><span class="wo-mini-rat">${esc(p.rat)}</span><span class="wo-mini-pos">${esc(p.pos)}</span>
      <span class="wo-mini-ph">${img(p.photo)}</span><span class="wo-mini-name">${esc(p.name)}</span></div>`;
  }
  function cardHtml(m) {
    const stats = [["RIT", m.pac], ["TIR", m.sho], ["PAS", m.pas], ["REG", m.dri], ["DEF", m.def], ["FÍS", m.phy]]
      .map(([k, v]) => `<span class="wo-stat"><b>${v == null ? "–" : esc(v)}</b>${k}</span>`).join("");
    return `<div class="wo-card"><div class="wo-card-holo"></div>
        <div class="wo-card-head"><div class="wo-card-top"><span class="wo-card-rat">${esc(m.rat)}</span><span class="wo-card-pos">${esc(m.pos)}</span>
          <span class="wo-card-icons">${img(m.nation, "wo-ci-flag")}${img(m.to && m.to.logo)}</span></div>
        <div class="wo-card-ph">${img(m.photo)}</div></div>
        <div class="wo-card-name">${esc(m.name)}</div>
        <div class="wo-card-stats">${stats}</div>
        <div class="wo-card-foot">${esc(m.buyer)} · ${m.priceHtml || "ϝ" + fcNumber(m.price)}</div>
      </div>`;
  }
  // Fuegos artificiales en un canvas detrás de la escena. Devuelve la función para detenerlos.
  function fireworks(layer, scale) {
    const cv = document.createElement("canvas");
    cv.className = "wo-fw";
    layer.insertBefore(cv, layer.querySelector(".wo-stage"));
    const ctx = cv.getContext("2d");
    const W = cv.width = Math.round(layer.clientWidth * scale), H = cv.height = Math.round(layer.clientHeight * scale);
    const st = getComputedStyle(layer);
    const cols = [st.getPropertyValue("--wo2").trim() || "#f5d27a", st.getPropertyValue("--wo1").trim() || "#c9893a", "#ffffff", "#ff6b6b", "#4fd1ff", "#7dff8a", "#ffd93d"];
    let parts = [], next = 0, last = 0, raf = 0, alive = true;
    const burst = () => {
      const s = Math.random();
      const x = s < 0.35 ? W * (0.08 + Math.random() * 0.22) : s < 0.7 ? W * (0.7 + Math.random() * 0.22) : W * (0.2 + Math.random() * 0.6);
      const y = s < 0.7 ? H * (0.15 + Math.random() * 0.6) : H * (0.08 + Math.random() * 0.14);
      const c = cols[Math.floor(Math.random() * cols.length)], n = 60 + Math.floor(Math.random() * 25), sp = (3.6 + Math.random() * 2.2) * scale;
      for (let i = 0; i < n; i++) {
        const ang = (i / n) * Math.PI * 2 + Math.random() * 0.2, v = sp * (0.6 + Math.random() * 0.5);
        parts.push({ x, y, vx: Math.cos(ang) * v, vy: Math.sin(ang) * v, life: 1, c, r: (2 + Math.random() * 1.6) * scale });
      }
    };
    const loop = t => {
      if (!alive) return;
      const k = last ? Math.min(3, (t - last) / 16.7) : 1;
      last = t;
      if (t >= next) { burst(); if (!next) burst(); next = t + 300 + Math.random() * 300; }
      ctx.clearRect(0, 0, W, H);
      parts = parts.filter(p => p.life > 0);
      for (const p of parts) {
        p.vx *= Math.pow(0.97, k); p.vy = p.vy * Math.pow(0.97, k) + 0.05 * scale * k;
        p.x += p.vx * k; p.y += p.vy * k; p.life -= 0.011 * k;
        ctx.fillStyle = p.c;
        ctx.globalAlpha = Math.max(0, p.life) * 0.25;
        ctx.beginPath(); ctx.arc(p.x, p.y, p.r * 2.6, 0, Math.PI * 2); ctx.fill();
        ctx.globalAlpha = Math.max(0, p.life);
        ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.fill();
      }
      ctx.globalAlpha = 1;
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => { alive = false; cancelAnimationFrame(raf); cv.remove(); };
  }
  // Posición de un elemento dentro de `root` (offsetLeft/Top: no les afecta el zoom de la grabación).
  function offsetIn(el, root) {
    let x = 0, y = 0;
    for (let e = el; e && e !== root; e = e.offsetParent) { x += e.offsetLeft; y += e.offsetTop; }
    return { x, y };
  }

  // ---- Animación ----
  function run(layer, data, opts) {
    opts = opts || {};
    const sound = k => { try { opts.sound && opts.sound(k); } catch (e) {} };
    const vibrate = p => { try { opts.vibrate && opts.vibrate(p); } catch (e) {} };
    const timers = [];
    const at = (s, fn) => timers.push(setTimeout(fn, s * 1000));
    let fwStop = null, stopped = false;
    layer.classList.add("wo-layer", "wo-" + tier(data.recap ? 80 : data.rat));
    layer.innerHTML = `<div class="wo-beams"></div><div class="wo-stage"></div>`;
    const stage = layer.querySelector(".wo-stage");
    const show = (html, k) => { stage.innerHTML = `<div class="wo-step">${html}</div>`; sound(k); };
    const ctl = {
      stop() { stopped = true; timers.forEach(clearTimeout); if (fwStop) fwStop(); },
      skip() {},
    };
    if (data.recap) { runRecap(); return ctl; }

    // 1. Sobre: en la app se rasga deslizando el dedo por la línea; en el video, solo.
    let opened = false, cardShown = false, squadDone = false;
    sound("rise");
    stage.innerHTML = `<div class="wo-pack-wrap">${PACK}${opts.interactive ? `<span class="wo-pack-hint wo-swipe"><span class="wo-swipe-hand">👉</span>Desliza para abrir</span>` : ""}</div>`;
    const pack = stage.querySelector(".wo-pack"), flap = pack.querySelector(".wo-pack-top"), line = pack.querySelector(".wo-tear-line");
    const tearTo = p => {
      p = Math.max(0, Math.min(1, p));
      line.style.width = (p * 100) + "%";
      flap.style.transform = `translate(${-p * 6}px, ${-p * 10}px) rotate(${-p * 14}deg)`;
    };
    function open() {
      if (opened || stopped) return;
      opened = true;
      tearTo(1); flap.style.transform = ""; line.style.opacity = "0";
      pack.classList.add("wo-open");
      const hint = stage.querySelector(".wo-pack-hint"); if (hint) hint.remove();
      sound("hit"); vibrate(30);
      at(OPEN_FLASH, () => { const fl = document.createElement("div"); fl.className = "wo-flash"; layer.appendChild(fl); setTimeout(() => fl.remove(), 1000); sound("open"); });
      at(OPEN_REVEAL, reveal);
      if (opts.onOpen) opts.onOpen();
    }
    if (opts.interactive) {
      let x0 = null, last = 0, lastSnd = 0;
      const w = () => pack.getBoundingClientRect().width || 180;
      pack.addEventListener("pointerdown", e => { if (opened) return; x0 = e.clientX; last = 0; try { pack.setPointerCapture(e.pointerId); } catch (_) {} });
      pack.addEventListener("pointermove", e => {
        if (x0 == null || opened) return;
        const p = Math.max(last, (e.clientX - x0) / w());   // solo avanza (de izquierda a derecha)
        if (p > last + 0.02 && Date.now() - lastSnd > 70) { sound("scratch"); lastSnd = Date.now(); }
        last = p; tearTo(p);
        if (p >= 0.75) { x0 = null; open(); }
      });
      const release = () => { if (x0 == null || opened) return; x0 = null; if (last >= 0.5) open(); else { tearTo(0); last = 0; } };
      pack.addEventListener("pointerup", release);
      pack.addEventListener("pointercancel", release);
    } else {
      at(INTRO.tearStart, () => {
        const t0 = performance.now(), dur = (INTRO.tearEnd - INTRO.tearStart) * 1000;
        const step = () => { if (stopped || opened) return; const k = (performance.now() - t0) / dur; tearTo(k); if (k < 1) requestAnimationFrame(step); };
        step();
      });
      at(INTRO.tearEnd, open);
    }

    // 2. Revelación: nacionalidad, liga, posición, estrellas, transferencia, RAT y tarjeta.
    function reveal() {
      stage.innerHTML = "";
      at(T.nation, () => { show(imgOr(data.nation, "wo-flag", `<span class="wo-big">🌍</span>`), "hit"); vibrate(40); });
      at(T.league, () => show(imgOr(data.league, "wo-img", `<span class="wo-big">🏟️</span>`), "hit"));
      at(T.pos, () => show(`<span class="wo-big">${esc(data.pos)}</span>${data.altPos ? `<span class="wo-sub">${esc(data.altPos)}</span>` : ""}`, "hit"));
      at(T.foot, () => show(`<span class="wo-stars"><span class="wo-sub">Regate</span><b>${stars(data.sm || 0)}</b></span>
        <span class="wo-stars"><span class="wo-sub">Pierna mala</span><b>${stars(data.wf || 0)}</b></span>`, "hit"));
      at(T.transfer, () => show(`<div class="wo-tr">${side(data.club)}<span class="wo-tr-arrow">➜</span>${side(data.to && data.to.logo)}</div>`, "hit"));
      at(T.rat, () => {
        show(`<span class="wo-lbl">RAT</span><span class="wo-big wo-rat">0</span>`, "rise");
        const el = stage.querySelector(".wo-rat"), from = Math.max(40, data.rat - 25), t0 = performance.now();
        const tick = () => {
          if (stopped || cardShown || !el.isConnected) return;
          const k = Math.min(1, (performance.now() - t0) / 1100);
          el.textContent = Math.round(from + (data.rat - from) * (1 - Math.pow(1 - k, 3)));
          if (k < 1) { if (opts.interactive && Math.random() < 0.15) sound("tick"); requestAnimationFrame(tick); }
        };
        tick();
      });
      at(T.card, () => showCard(false));
    }

    // 3. Tarjeta: recorrido de cámara, inclinación con el dedo y vuelo a la plantilla.
    let fly, cam, tilt, grid, scene;
    function showCard(skipped) {
      if (cardShown || stopped) return;
      cardShown = true; opened = true;
      timers.forEach(clearTimeout); timers.length = 0;
      const squad = (data.squad || []).slice(0, (data.squadMax || 14) - 1), max = data.squadMax || 14;
      stage.innerHTML = `<div class="wo-scene">
          <div class="wo-squad"><div class="wo-squad-head">${img(data.to && data.to.logo)}<div>
            <div class="wo-squad-team">${esc((data.to && data.to.name) || data.buyer)}</div>
            <div class="wo-squad-count">PLANTILLA <b>${squad.length}</b>/${max}</div></div></div>
            <div class="wo-grid">${Array.from({ length: max }, (_, i) => squad[i] ? mini(squad[i]) : `<div class="wo-slot"></div>`).join("")}</div></div>
          <div class="wo-fly"><div class="wo-cam"><div class="wo-tilt">${cardHtml(data)}</div></div></div>
        </div>`;
      scene = stage.querySelector(".wo-scene"); fly = scene.querySelector(".wo-fly"); cam = scene.querySelector(".wo-cam"); tilt = scene.querySelector(".wo-tilt");
      grid = scene.querySelector(".wo-grid");
      sound("reveal"); vibrate([60, 40, 120]);
      if (!fwStop) { try { fwStop = fireworks(layer, opts.fwScale || 1); } catch (e) {} }
      if (opts.interactive) enableTilt();
      if (skipped) { at(0.9, toSquad); return; }
      at(C.cam, () => cam.classList.add("wo-tour"));
      at(C.cam + 2.6, () => tilt.classList.add("wo-sway"));
      at(C.squad, () => scene.querySelector(".wo-squad").classList.add("wo-on"));
      at(C.fly, flyToSlot);
      at(C.count, countUp);
      if (opts.onEnd) at(C.end, opts.onEnd);
    }
    function enableTilt() {
      const card = tilt.querySelector(".wo-card");
      layer.addEventListener("pointermove", e => {
        if (!tilt || squadDone || fly.classList.contains("wo-flying")) return;
        const r = card.getBoundingClientRect(); if (!r.width) return;
        const dx = (e.clientX - r.left) / r.width - 0.5, dy = (e.clientY - r.top) / r.height - 0.5;
        tilt.classList.remove("wo-sway");
        tilt.style.setProperty("--ry", (dx * 26).toFixed(1) + "deg");
        tilt.style.setProperty("--rx", (-dy * 22).toFixed(1) + "deg");
        card.style.setProperty("--mx", ((dx + 0.5) * 100).toFixed(0) + "%");
        card.style.setProperty("--my", ((dy + 0.5) * 100).toFixed(0) + "%");
      });
    }
    function toSquad() {
      scene.querySelector(".wo-squad").classList.add("wo-on");
      at(0.4, flyToSlot); at(1.2, countUp);
    }
    function flyToSlot() {
      if (!grid) return;
      const idx = Math.min((data.squad || []).length, (data.squadMax || 14) - 1);
      const slot = grid.children[idx];
      cam.classList.remove("wo-tour"); tilt.classList.remove("wo-sway");
      tilt.style.setProperty("--rx", "0deg"); tilt.style.setProperty("--ry", "0deg");
      const s = offsetIn(slot, scene), f = offsetIn(fly, scene), k = slot.offsetWidth / fly.offsetWidth;
      fly.classList.add("wo-flying");
      fly.style.transform = `translate(${s.x - f.x}px, ${s.y - f.y}px) scale(${k})`;
      fly.style.opacity = "0";
      sound("whoosh");
    }
    function countUp() {
      if (!grid || squadDone) return;
      squadDone = true;
      const n = (data.squad || []).length, idx = Math.min(n, (data.squadMax || 14) - 1);
      const tmp = document.createElement("div");
      tmp.innerHTML = mini(data, "wo-new");
      grid.children[idx].replaceWith(tmp.firstElementChild);
      const b = scene.querySelector(".wo-squad-count b");
      b.textContent = n + 1; b.classList.add("wo-bump");
      sound("hit"); vibrate(40);
      if (opts.interactive) {
        layer.querySelector(".wo-skip") && layer.querySelector(".wo-skip").remove();
        const ok = document.createElement("button");
        ok.type = "button"; ok.className = "btn-primary wo-ok"; ok.textContent = "¡Listo!";
        ok.addEventListener("click", () => opts.onClose && opts.onClose());
        scene.appendChild(ok);
      }
    }
    // Saltar: antes de la tarjeta, la muestra; ya con la tarjeta, la manda directo a la plantilla.
    ctl.skip = () => {
      if (stopped) return;
      if (!cardShown) { if (opts.onOpen && !opened) opts.onOpen(); showCard(true); return; }
      if (!squadDone) { timers.forEach(clearTimeout); timers.length = 0; scene.querySelector(".wo-squad").classList.add("wo-on"); fly.style.display = "none"; countUp(); }
    };
    if (opts.interactive) {
      const sk = document.createElement("button");
      sk.type = "button"; sk.className = "wo-skip"; sk.textContent = "Saltar ⏭";
      sk.addEventListener("click", e => { e.stopPropagation(); ctl.skip(); });
      layer.appendChild(sk);
    }
    return ctl;

    // Resumen del cierre del Mercado (video): título, cada equipo con sus compras y ventas, y cierre.
    function runRecap() {
      const total = data.teams.reduce((n, t) => n + t.buys.length + t.sells.length, 0);
      stage.innerHTML = `<div class="wo-recap"><div class="wo-recap-sub">Cierre del Mercado</div>
        <div class="wo-recap-title">Así quedó<br>rumbo a la ${esc(data.label)}</div></div>`;
      data.teams.forEach((tm, i) => at(R.intro + R.team * i, () => {
        // Con muchos movimientos las tarjetas se achican; si aun así no caben, "+N más".
        const n = tm.buys.length + tm.sells.length, zoom = n <= 6 ? 1.22 : n <= 12 ? 1 : 0.82, cap = n <= 12 ? 12 : 10;
        const row = (list, sold) => {
          const shown = list.slice(0, cap), extra = list.length - shown.length, step = Math.min(0.12, 1.4 / Math.max(1, shown.length));
          return shown.map((p, j) => mini(p, sold ? "wo-sold" : "").replace('class="wo-mini', `style="animation-delay:${(0.25 + j * step).toFixed(2)}s" class="wo-mini`)).join("") +
            (extra > 0 ? `<div class="wo-more">+${extra} más</div>` : "");
        };
        stage.innerHTML = `<div class="wo-recap" style="--wo-zoom:${zoom}"><div class="wo-recap-team">
            <div class="wo-squad-head">${img(tm.logo)}<div class="wo-squad-team">${esc(tm.name)}</div></div>
            ${tm.buys.length ? `<div class="wo-recap-lbl">COMPRAS</div><div class="wo-recap-row">${row(tm.buys, false)}</div>` : ""}
            ${tm.sells.length ? `<div class="wo-recap-lbl">VENTAS</div><div class="wo-recap-row">${row(tm.sells, true)}</div>` : ""}
          </div></div>`;
      }));
      at(R.intro + R.team * data.teams.length, () => {
        stage.innerHTML = `<div class="wo-recap"><div class="wo-recap-sub">${total} movimiento${total === 1 ? "" : "s"}</div>
          <div class="wo-recap-title">¡Nos vemos<br>en la ${esc(data.label)}!</div></div>`;
        try { fwStop = fireworks(layer, opts.fwScale || 1); } catch (e) {}
      });
    }
  }

  window.WalkoutFX = { run, duration, soundSchedule, sfx, music, tier, INTRO, T, C };
})();
