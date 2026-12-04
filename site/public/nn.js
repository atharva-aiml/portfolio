/* Interactive neural network for the hero.
 * - hover a neuron: highlights its connections + shows its activation
 * - click an input neuron (or Enter on keyboard focus): toggles that skill and re-runs inference
 * - click anywhere else / "Run forward pass": fires signals through the net
 * - drag any neuron: it follows the pointer and springs back on release
 * - pointer proximity: nearby neurons lean toward the cursor ("attention")
 * Output probabilities come from a real (tiny) forward pass over the toggled inputs.
 */
(function () {
  const TAU = Math.PI * 2;

  function NeuralNet(canvas, opts) {
    const ctx = canvas.getContext('2d');
    const reduce = opts.reduceMotion;
    const INPUTS = opts.inputs, OUTPUTS = opts.outputs;
    const SIZES = [INPUTS.length, 7, 7, OUTPUTS.length];
    const C = { acc: '#e8452c', acc2: '#1f4fd8', ink: '#141414', mute: '#6b675e', line: '#d9d3c5' };
    const clamp = gsap.utils.clamp(0, 1);
    let W = 0, H = 0, layers = [], edges = [], signals = [], dragging = null, hover = null, focusIdx = 0, focused = false;
    let mouse = { x: -999, y: -999, in: false }, spread = 0, visible = true, running = true, auto = true, idleT = 0, passId = 0;
    const active = INPUTS.map(() => true);
    const probs = OUTPUTS.map(() => ({ v: 1 / OUTPUTS.length }));

    // deterministic pseudo-random weights so the network looks the same every visit
    let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

    function build() {
      layers = SIZES.map((n, li) => Array.from({ length: n }, (_, i) => ({ li, i, bx: 0, by: 0, ox: 0, oy: 0, px: 0, py: 0, a: 0, act: 0, pass: -1, r: li === 0 || li === SIZES.length - 1 ? 9 : 7 })));
      edges = [];
      for (let l = 0; l < layers.length - 1; l++)
        for (const a of layers[l]) for (const b of layers[l + 1]) edges.push({ a, b, w: rnd() * 2 - 1, glow: 0 });
      // semantic output weights: make the last layer meaningful
      layout();
    }

    function layout() {
      const r = canvas.getBoundingClientRect(), dpr = Math.min(devicePixelRatio || 1, 2);
      W = r.width; H = r.height;
      canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const left = W * 0.2, right = W * 0.6, top = H * 0.1, bot = H * 0.88;
      layers.forEach((layer, li) => {
        const x = left + (right - left) * (li / (layers.length - 1));
        const gap = Math.min((bot - top) / (layer.length - 1 || 1), H * 0.13);
        const mid = (top + bot) / 2;
        layer.forEach((n, i) => { n.bx = x; n.by = mid + (i - (layer.length - 1) / 2) * gap; });
      });
    }

    // a real forward pass: inputs -> tanh hidden -> tanh hidden -> softmax over semantic logits
    function infer() {
      layers[0].forEach((n, i) => (n.act = active[i] ? 1 : 0));
      for (let l = 1; l < layers.length - 1; l++)
        for (const b of layers[l]) {
          let s = 0; for (const e of edges) if (e.b === b) s += e.w * e.a.act;
          b.act = (Math.tanh(s) + 1) / 2;
        }
      // output logits are a readable, hand-set mapping of skills -> roles (Python, LLMs, RAG, Agents, Systems)
      const x = active.map(v => (v ? 1 : 0));
      const logits = opts.outputWeights.map(w => w.reduce((s, wi, i) => s + wi * x[i], 0));
      const m = Math.max(...logits), ex = logits.map(v => Math.exp((v - m) * 1.6)), sum = ex.reduce((a, b) => a + b, 0);
      const p = ex.map(v => v / sum);
      layers[layers.length - 1].forEach((n, i) => (n.act = p[i]));
      probs.forEach((o, i) => gsap.to(o, { v: p[i], duration: reduce ? 0 : 0.9, ease: 'power3.out', overwrite: true }));
      const best = p.indexOf(Math.max(...p));
      opts.onState && opts.onState({ label: OUTPUTS[best], p: p[best], active: INPUTS.filter((_, i) => active[i]) });
    }

    function fireFrom(node) {
      const id = ++passId;
      node.a = 1; node.pass = id;
      if (reduce) return;
      for (const e of edges) if (e.a === node && (e.w > -0.2 || node.li === 0)) signals.push({ e, t: 0, s: 1.4 + Math.random() * 0.8, id });
    }

    function forward() {
      idleT = 0;
      layers[0].forEach((n, i) => active[i] && fireFrom(n));
      if (reduce) layers.flat().forEach(n => (n.a = n.act));
    }

    const P = n => ({ x: n.bx + n.ox + n.px, y: n.by + n.oy + n.py });
    const nodeAt = (x, y) => layers.flat().find(n => { const p = P(n); return Math.hypot(p.x - x, p.y - y) < n.r + 9; }) || null;

    function step(dt) {
      idleT += dt;
      if (auto && !reduce && idleT > 3.2) forward();
      // proximity "attention": nodes lean toward the cursor; scroll spread pushes layers apart
      for (const n of layers.flat()) {
        let tx = 0, ty = 0;
        if (mouse.in && n !== dragging) {
          const p = { x: n.bx + n.ox, y: n.by + n.oy }, dx = mouse.x - p.x, dy = mouse.y - p.y, d = Math.hypot(dx, dy);
          if (d < 130) { const f = (1 - d / 130) * 14; tx = (dx / (d || 1)) * f; ty = (dy / (d || 1)) * f; }
        }
        tx += (n.li - 1.5) * spread * 40; ty += (n.i - (layers[n.li].length - 1) / 2) * spread * 22;
        n.px += (tx - n.px) * Math.min(1, dt * 8); n.py += (ty - n.py) * Math.min(1, dt * 8);
        n.a = Math.max(n.a - dt * 0.9, 0);
      }
      for (const e of edges) e.glow = Math.max(e.glow - dt * 1.6, 0);
      // advance signals; when one lands it activates the next neuron (once per pass) which fans out
      signals = signals.filter(s => {
        s.t += dt * s.s;
        if (s.t < 1) return true;
        const b = s.e.b; s.e.glow = 1; b.a = Math.max(b.a, 0.4 + b.act * 0.6);
        if (b.pass !== s.id && b.li < layers.length - 1) {
          b.pass = s.id;
          if (b.act > 0.35) for (const e of edges) if (e.a === b && e.w > 0) signals.push({ e, t: 0, s: 1.4 + Math.random() * 0.8, id: s.id });
        }
        return false;
      });
      if (signals.length > 400) signals.splice(0, signals.length - 400);
    }

    function draw() {
      ctx.clearRect(0, 0, W, H);
      const hl = hover || (focused ? layers[0][focusIdx] : null);
      // edges
      for (const e of edges) {
        const a = P(e.a), b = P(e.b), touch = hl && (e.a === hl || e.b === hl);
        const base = 0.05 + Math.abs(e.w) * 0.1 * (e.a.li === 0 && !active[e.a.i] ? 0.2 : 1);
        const alpha = touch ? 0.25 + Math.abs(e.w) * 0.55 : base + e.glow * 0.5;
        ctx.strokeStyle = e.w >= 0 ? `rgba(232,69,44,${alpha})` : `rgba(31,79,216,${alpha})`;
        ctx.lineWidth = touch ? 1.4 : 1;
        ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
      }
      // signals with short trails
      for (const s of signals) {
        const a = P(s.e.a), b = P(s.e.b), t = s.t, t0 = Math.max(0, t - 0.18);
        ctx.strokeStyle = 'rgba(232,69,44,.55)'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(a.x + (b.x - a.x) * t0, a.y + (b.y - a.y) * t0); ctx.lineTo(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t); ctx.stroke();
        ctx.fillStyle = C.acc; ctx.beginPath(); ctx.arc(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, 2.4, 0, TAU); ctx.fill();
      }
      // neurons
      const fs = Math.max(10, Math.min(12, W * 0.022));
      ctx.font = `${fs}px "IBM Plex Mono", monospace`; ctx.textBaseline = 'middle';
      for (const layer of layers) for (const n of layer) {
        const p = P(n), off = n.li === 0 && !active[n.i], isH = n === hl;
        if (n.a > 0.02) { ctx.fillStyle = `rgba(232,69,44,${n.a * 0.18})`; ctx.beginPath(); ctx.arc(p.x, p.y, n.r + 10 * n.a, 0, TAU); ctx.fill(); }
        ctx.fillStyle = off ? '#fbf9f4' : n.a > 0.05 ? `rgba(232,69,44,${0.25 + n.a * 0.75})` : '#fbf9f4';
        ctx.strokeStyle = isH ? C.acc : off ? C.line : C.ink; ctx.lineWidth = isH ? 2 : 1.2;
        ctx.beginPath(); ctx.arc(p.x, p.y, n.r + (isH ? 2 : 0), 0, TAU); ctx.fill(); ctx.stroke();
        if (n.li === 0) {
          ctx.textAlign = 'right'; ctx.fillStyle = off ? '#a49f93' : C.ink;
          ctx.fillText(INPUTS[n.i], p.x - n.r - 10, p.y);
          if (off) { ctx.strokeStyle = '#a49f93'; ctx.beginPath(); const w = ctx.measureText(INPUTS[n.i]).width; ctx.moveTo(p.x - n.r - 10 - w, p.y); ctx.lineTo(p.x - n.r - 10, p.y); ctx.stroke(); }
        }
      }
      // output labels + probability bars
      const out = layers[layers.length - 1], barX = out[0].bx + 22, barW = W - barX - 12;
      out.forEach((n, i) => {
        const p = P(n), v = probs[i].v, best = probs.every(o => o.v <= v);
        ctx.textAlign = 'left'; ctx.fillStyle = best ? C.ink : C.mute;
        ctx.font = `${best ? 500 : 400} ${fs}px "IBM Plex Mono", monospace`;
        ctx.fillText(OUTPUTS[i], p.x + n.r + 12, p.y - 9);
        ctx.fillStyle = C.line; ctx.fillRect(p.x + n.r + 12, p.y + 4, barW - n.r - 50, 4);
        ctx.fillStyle = best ? C.acc : C.mute; ctx.fillRect(p.x + n.r + 12, p.y + 4, (barW - n.r - 50) * v, 4);
        ctx.fillStyle = best ? C.acc : C.mute; ctx.textAlign = 'right';
        ctx.fillText(v.toFixed(2), W - 8, p.y + 6);
      });
      ctx.font = `${fs}px "IBM Plex Mono", monospace`;
      // layer captions
      ctx.fillStyle = C.mute; ctx.textAlign = 'center';
      ['input', 'hidden₁', 'hidden₂', 'softmax'].forEach((s, li) => ctx.fillText(s, layers[li][0].bx, H * 0.97));
      // tooltip for hovered neuron
      if (hl) {
        const p = P(hl), txt = hl.li === 0 ? `${INPUTS[hl.i]} · ${active[hl.i] ? 'on' : 'off'} · click to toggle`
          : hl.li === layers.length - 1 ? `p(${OUTPUTS[hl.i]}) = ${probs[hl.i].v.toFixed(3)}` : `h${hl.li}·n${hl.i}  act ${hl.act.toFixed(2)}`;
        const tw = ctx.measureText(txt).width + 16, tx = Math.min(Math.max(p.x - tw / 2, 4), W - tw - 4), ty = p.y - hl.r - 34;
        ctx.fillStyle = C.ink; ctx.fillRect(tx, ty, tw, 22);
        ctx.fillStyle = '#f4f1ea'; ctx.textAlign = 'left'; ctx.fillText(txt, tx + 8, ty + 11);
      }
    }

    let last = performance.now();
    function loop(now) {
      if (!running || !visible) return;
      const dt = Math.min((now - last) / 1000, 0.05); last = now;
      step(dt); draw();
      requestAnimationFrame(loop);
    }
    const start = () => { if (running && visible) { last = performance.now(); requestAnimationFrame(loop); } };

    // ---------- interaction ----------
    const local = e => { const r = canvas.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
    let downAt = null;
    canvas.addEventListener('pointermove', e => {
      const p = local(e); mouse.x = p.x; mouse.y = p.y; mouse.in = true;
      if (dragging) { dragging.ox = p.x - dragging.bx; dragging.oy = p.y - dragging.by; dragging.a = 1; return; }
      hover = nodeAt(p.x, p.y);
      canvas.style.cursor = hover ? (hover.li === 0 ? 'pointer' : 'grab') : 'crosshair';
      if (reduce) draw();
    });
    canvas.addEventListener('pointerleave', () => { mouse.in = false; hover = null; if (reduce) draw(); });
    canvas.addEventListener('pointerdown', e => {
      const p = local(e); downAt = p; const n = nodeAt(p.x, p.y);
      if (n) { dragging = n; gsap.killTweensOf(n); canvas.setPointerCapture(e.pointerId); canvas.style.cursor = 'grabbing'; }
    });
    canvas.addEventListener('pointerup', e => {
      const p = local(e), moved = downAt && Math.hypot(p.x - downAt.x, p.y - downAt.y) > 6, n = dragging;
      dragging = null;
      if (n) gsap.to(n, { ox: 0, oy: 0, duration: reduce ? 0 : 1.1, ease: 'elastic.out(1, 0.35)' });
      if (moved) return;
      if (n && n.li === 0) { toggle(n.i); return; }
      if (n) { fireFrom(n); return; }
      // ripple + full forward pass from an empty-space click
      ripple(p.x, p.y); forward();
    });
    canvas.addEventListener('focus', () => { focused = true; if (reduce) draw(); });
    canvas.addEventListener('blur', () => { focused = false; if (reduce) draw(); });
    canvas.addEventListener('keydown', e => {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); focusIdx = (focusIdx + (e.key === 'ArrowDown' ? 1 : -1) + INPUTS.length) % INPUTS.length; }
      else if (e.key === 'Enter') { e.preventDefault(); toggle(focusIdx); }
      else if (e.key === ' ') { e.preventDefault(); forward(); }
      if (reduce) draw();
    });

    const ripples = [];
    function ripple(x, y) {
      if (reduce) return;
      const r = { x, y, s: 0, o: 0.5 }; ripples.push(r);
      gsap.to(r, { s: 90, o: 0, duration: 0.8, ease: 'power2.out', onComplete: () => ripples.splice(ripples.indexOf(r), 1) });
    }
    const baseDraw = draw;
    draw = function () { baseDraw(); for (const r of ripples) { ctx.strokeStyle = `rgba(232,69,44,${r.o})`; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(r.x, r.y, r.s, 0, TAU); ctx.stroke(); } };

    function toggle(i) {
      if (active[i] && active.filter(Boolean).length === 1) { fireFrom(layers[0][i]); return; } // keep at least one input on
      active[i] = !active[i]; infer();
      if (active[i]) fireFrom(layers[0][i]); else forward();
      if (reduce) { layers.flat().forEach(n => (n.a = n.act)); draw(); }
    }

    new IntersectionObserver(([en]) => { visible = en.isIntersecting; start(); }).observe(canvas);
    document.addEventListener('visibilitychange', () => { running = !document.hidden; start(); });
    let rt; addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(() => { layout(); if (reduce) draw(); }, 120); });

    build(); infer();
    if (reduce) { layers.flat().forEach(n => (n.a = n.act)); draw(); } else { start(); setTimeout(forward, 600); }

    return {
      forward: () => { forward(); ripple(W * 0.2, H / 2); },
      reset: () => { active.fill(true); infer(); forward(); if (reduce) draw(); },
      setAuto: v => (auto = v),
      setSpread: v => (spread = clamp(v)),
    };
  }

  window.NeuralNet = NeuralNet;
})();
