/* Shared shell for the hero templates: injects the real hero copy + review bar,
   registers GSAP plugins and exposes small helpers every template uses. */
gsap.registerPlugin(ScrambleTextPlugin, DrawSVGPlugin);
const H = (() => {
  const REDUCE = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const LIST = [['1-rag', 'Live RAG'], ['2-graph', 'Knowledge graph'], ['3-agent', 'Agent at work'], ['4-tokens', 'Token stream'],
    ['5-extract', 'Doc → JSON'], ['6-galaxy', 'Embedding galaxy'], ['7-particles', 'Particle type'], ['8-heatmap', 'Attention heads']];

  function shell(n) {
    const [id, name] = LIST[n - 1];
    document.body.insertAdjacentHTML('afterbegin', `
      <div class="tbar"><span>Hero template <b>${n}/8</b> · ${name}</span>
        <nav>${LIST.map(([f, t], i) => `<a href="${f}.html" class="${i + 1 === n ? 'on' : ''}">${i + 1} ${t}</a>`).join('')}<a href="index.html">all</a></nav></div>`);
    $('#copy').innerHTML = `
      <div class="paper"><span class="live"></span><span>Open to AI Engineer roles · Pune, India</span></div>
      <h1>Atharva<br><em>Patil</em></h1>
      <div class="title"><span class="tag-ink">AI Engineer</span><span>Building Intelligent Systems</span></div>
      <p class="lede">Engineering production-oriented AI systems that turn real-world business problems into intelligent, AI-powered solutions.</p>
      <dl class="specs"><dt>specializes</dt><dd>LLM applications · RAG systems · Agentic AI · Intelligent automation</dd>
        <dt>architecture</dt><dd>Modular AI systems · Scalable backend infrastructure · API-driven architectures</dd>
        <dt>practice</dt><dd>Evaluation-first AI engineering · Production-oriented development · Reliable AI workflows</dd></dl>
      <div class="btns"><a class="btn primary" href="#">↓ Download Resume (PDF)</a><a class="btn ghost" href="#">Read the case studies</a></div>`;
    if (!REDUCE) gsap.from('#copy > *, .fig', { opacity: 0, y: 20, stagger: 0.06, duration: 0.8, ease: 'power3.out' });
  }

  // HiDPI canvas that tracks its CSS size
  function canvas(cv) {
    const ctx = cv.getContext('2d'), o = { ctx, w: 0, h: 0 };
    const fit = () => { const r = cv.getBoundingClientRect(), d = Math.min(devicePixelRatio || 1, 2); o.w = r.width; o.h = r.height; cv.width = Math.round(r.width * d); cv.height = Math.round(r.height * d); ctx.setTransform(d, 0, 0, d, 0, 0); o.onfit && o.onfit(); };
    fit(); let t; addEventListener('resize', () => { clearTimeout(t); t = setTimeout(fit, 120); });
    return o;
  }

  // ticker-driven render loop that pauses when the tab is hidden or the element is off-screen
  function loop(el, fn) {
    let vis = true; const tick = (time, dt) => fn(Math.min(dt / 1000, 0.05), time);
    const on = () => (vis && !document.hidden ? gsap.ticker.add(tick) : gsap.ticker.remove(tick));
    new IntersectionObserver(([e]) => { vis = e.isIntersecting; on(); }).observe(el);
    document.addEventListener('visibilitychange', on); on();
  }

  const local = (e, el) => { const r = el.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  function tip(stage) { const t = document.createElement('div'); t.className = 'tip'; stage.appendChild(t);
    return { show(txt, x, y) { t.textContent = txt; const w = t.offsetWidth; gsap.set(t, { x: Math.min(Math.max(x - w / 2, 4), stage.clientWidth - w - 4), y: y - 34, opacity: 1 }); }, hide() { gsap.set(t, { opacity: 0 }); } }; }
  const scramble = (el, text, d = 0.6) => (REDUCE ? (el.textContent = text) : gsap.to(el, { duration: d, scrambleText: { text, chars: '01', speed: 0.6 }, overwrite: true }));
  // seeded random so every visit looks the same
  const rng = (s = 7) => () => (s = (s * 16807) % 2147483647) / 2147483647;
  return { REDUCE, $, $$, shell, canvas, loop, local, tip, scramble, rng, C: { acc: '#e8452c', acc2: '#1f4fd8', ink: '#141414', mute: '#6b675e', line: '#d9d3c5', ok: '#1d8a52', amber: '#c98a12', teal: '#0f8a7a', paper: '#fbf9f4', bg: '#f4f1ea' } };
})();
