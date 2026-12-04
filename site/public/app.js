/* Portfolio app: fetch content -> render -> wire GSAP interactions. */
gsap.registerPlugin(ScrollTrigger, ScrollToPlugin, SplitText, ScrambleTextPlugin, DrawSVGPlugin, Flip);
gsap.defaults({ ease: 'power3.out', duration: 0.8 });

const REDUCE = matchMedia('(prefers-reduced-motion: reduce)').matches;
const FINE = matchMedia('(pointer: fine)').matches;
// phones: no hero neural network (decided once on load, so a rotate doesn't rebuild the page)
const PHONE = matchMedia('(max-width: 760px)').matches;
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => gsap.utils.toArray(s, r);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// Escaping stops HTML injection but not a "javascript:" URL, so links from content are scheme-checked once on load.
const urlWithScheme = (u, schemes) => { try { return schemes.includes(new URL(u, location.origin).protocol) ? String(u) : ''; } catch { return ''; } };
function sanitizeContentUrls(d) {
  const p = d.profile || {};
  p.resumeUrl = urlWithScheme(p.resumeUrl, ['http:', 'https:']);
  for (const l of p.links || []) l.url = urlWithScheme(l.url, ['http:', 'https:', 'mailto:']);
  for (const pr of d.projects || []) {
    pr.liveUrl = urlWithScheme(pr.liveUrl, ['http:', 'https:']) || null; // no live link at all if it fails the check
    pr.repoUrl = urlWithScheme(pr.repoUrl, ['https:']) || null;
    for (const dg of pr.diagrams || []) for (const k of ['src', 'thumb', 'download']) if (dg[k]) dg[k] = urlWithScheme(dg[k], ['http:', 'https:']);
  }
  for (const a of d.achievements || []) {
    if (a.certificate) for (const k of ['src', 'full']) a.certificate[k] = urlWithScheme(a.certificate[k], ['http:', 'https:']);
  }
  for (const r of d.research || []) {
    r.pdf = urlWithScheme(r.pdf, ['http:', 'https:']);
    r.previews = (r.previews || []).filter(pv => (pv.src = urlWithScheme(pv.src, ['http:', 'https:'])));
  }
  return d;
}
const COLORS = { acc: '#e8452c', acc2: '#1f4fd8' };
let DATA = null;

/* =========================================================
   1. BOOT: fetch content with loading / error / retry states
   ========================================================= */
const bootBar = gsap.to('#bootbar', { scaleX: 0.85, duration: 2.4, ease: 'power2.out', paused: true });

async function boot() {
  $('#booterr').hidden = true; $('#boot').hidden = false;
  gsap.set('#boot', { autoAlpha: 1 });
  bootBar.restart();
  const log = $('#bootlog');
  try {
    const ctrl = new AbortController(), t = setTimeout(() => ctrl.abort(), 8000);
    const res = await fetch('/api/content', { signal: ctrl.signal, headers: { Accept: 'application/json' } });
    clearTimeout(t);
    if (!res.ok) throw new Error(`Server responded ${res.status}`);
    DATA = sanitizeContentUrls(await res.json());
    log.textContent = 'weights loaded · compiling graph…';
    // explicitly load the faces SplitText measures, so lines split with real metrics
    await Promise.race([
      Promise.all(['400 1em "Instrument Serif"', 'italic 400 1em "Instrument Serif"', '400 1em "IBM Plex Mono"', '400 1em Inter'].map(f => document.fonts.load(f))),
      new Promise(r => setTimeout(r, 2500)),
    ]).catch(() => {});
    render(DATA);
    gsap.to('#bootbar', { scaleX: 1, duration: 0.3, overwrite: true });
    gsap.to('#boot', { autoAlpha: 0, duration: 0.5, delay: 0.25, onComplete: () => { $('#boot').hidden = true; } });
    document.body.classList.remove('is-loading');
    init();
  } catch (err) {
    bootBar.pause();
    $('#boot').hidden = true;
    $('#booterr').hidden = false;
    $('#booterrmsg').textContent = err.name === 'AbortError' ? 'The request timed out. Check your connection and try again.' : `${err.message}. Please try again.`;
    $('#retry').focus();
  }
}
$('#retry').addEventListener('click', boot);

/* =========================================================
   2. RENDER
   ========================================================= */
const CORE_SKILL = 0.88; // skills at or above this level are shown in bold as core skills

// an award: what was built and won, beside a framed certificate preview (opens the full image)
function awardHTML(a) {
  const c = a.certificate;
  return `<article class="aw reveal">
    <div class="aw-body">
      <div class="aw-badge"><span class="aw-place">${esc(a.award)}</span><span>${esc(a.event)}</span></div>
      <h3 class="rs-title">${esc(a.title)}</h3>
      <p class="rs-authors">${[a.eventNote, a.date, a.place].filter(Boolean).map(esc).join(' · ')}</p>
      ${a.summary ? `<p class="rs-sum">${esc(a.summary)}</p>` : ''}
      ${a.points?.length ? `<h4>What I built</h4><ul class="rs-list">${a.points.map(t => `<li>${esc(t)}</li>`).join('')}</ul>` : ''}
      ${a.tech?.length ? `<div class="tags">${a.tech.map(t => `<span class="tag">${esc(t)}</span>`).join('')}</div>` : ''}
    </div>
    ${c?.src ? `<div class="aw-preview">
      <a class="aw-cert" href="${esc(c.full || c.src)}" target="_blank" rel="noopener" data-cursor="view" aria-label="View the certificate full size (opens in a new tab)">
        <img src="${esc(c.src)}" width="${c.w}" height="${c.h}" loading="lazy" decoding="async" alt="${esc(c.alt || '')}">
      </a>
      <p class="caption aw-cap">Certificate of achievement · click to view full size</p>
    </div>` : ''}
  </article>`;
}

// a published paper: a fanned stack of page previews (opens the PDF) beside its details
function researchHTML(r) {
  const pdf = esc(r.pdf), pv = r.previews || [];
  const authors = (r.authors || []).map(a => (a.me ? `<b>${esc(a.name)}</b>` : esc(a.name)) + (a.role ? ` <span class="rs-role">(${esc(a.role)})</span>` : '')).join(', ');
  return `<article class="rs reveal">
    <div class="rs-preview">
      ${pv.length && r.pdf ? `<a class="rs-stack" href="${pdf}" target="_blank" rel="noopener" data-cursor="read" aria-label="Read the paper “${esc(r.title)}” (PDF, opens in a new tab)" style="aspect-ratio:${r.w || 560}/${r.h || 792}">
        ${pv.map((p, k) => `<img class="rs-page" src="${esc(p.src)}" width="${r.w || 560}" height="${r.h || 792}" loading="lazy" decoding="async" alt="" style="z-index:${pv.length - k}">`).join('')}
      </a>
      <div class="rs-jump">${pv.map(p => `<a href="${pdf}#page=${p.page}" target="_blank" rel="noopener">p.${p.page} · ${esc(p.label)}</a>`).join('')}</div>` : ''}
      ${r.pdf ? `<div class="btns rs-btns">
        <a class="btn primary" href="${pdf}" target="_blank" rel="noopener"><span class="fill"></span><span>Read the paper ↗</span></a>
        <a class="btn ghost" href="${pdf}" download><span>↓ PDF</span></a>
      </div>` : ''}
    </div>
    <div class="rs-body">
      <div class="rs-k">${esc(r.type)} · ${esc(r.journalShort)} · ${esc(r.date)}</div>
      <h3 class="rs-title">${esc(r.title)}</h3>
      <p class="rs-authors">${authors}${r.affiliation ? ` · ${esc(r.affiliation)}` : ''}</p>
      <p class="rs-pub">${[r.journal, [r.volume, r.pages].filter(Boolean).join(', '), r.paperId, r.issn].filter(Boolean).map(esc).join(' · ')}</p>
      <p class="rs-sum">${esc(r.summary)}</p>
      ${r.contributions?.length ? `<h4>What we built</h4><ul class="rs-list">${r.contributions.map(t => `<li>${esc(t)}</li>`).join('')}</ul>` : ''}
      ${r.keywords?.length ? `<div class="tags">${r.keywords.map(t => `<span class="tag">${esc(t)}</span>`).join('')}</div>` : ''}
    </div>
  </article>`;
}

// a client project inside an experience entry, kept together as one block:
// always visible: name + client/period, summary, impact · revealed with the card's toggle: grouped work, stack
function xpProjectHTML(p, id) {
  return `<div class="xp-proj">
    <div class="xp-proj-head"><span class="xp-proj-name">${esc(p.name)}</span>${p.client ? `<span class="xp-proj-meta">Client · <b>${esc(p.client)}</b></span>` : ''}${p.period ? `<span class="xp-proj-meta">${esc(p.period)}</span>` : ''}</div>
    ${p.summary ? `<p class="xp-proj-sum">${esc(p.summary)}</p>` : ''}
    ${p.impact?.length ? `<ul>${p.impact.map(t => `<li><span class="hl">${esc(t)}</span></li>`).join('')}</ul>` : ''}
    <div class="more" id="${id}">
      ${(p.groups || []).map(g => `<h5>${esc(g.h)}</h5><ul>${g.items.map(t => `<li>${esc(t)}</li>`).join('')}</ul>`).join('')}
      ${p.tech?.length ? `<div class="tags xp-proj-tech">${p.tech.map(t => `<span class="tag">${esc(t)}</span>`).join('')}</div>` : ''}
    </div>
  </div>`;
}

function render(d) {
  const p = d.profile;
  document.title = `${p.firstName} ${p.lastName} · ${p.title}`;
  $('#navname').textContent = `${p.firstName} ${p.lastName}`;
  const projects = d.projects || [], xp = d.experience || [], skills = d.skills || [], research = d.research || [], awards = d.achievements || [];
  const groups = [...new Set(skills.map(s => s.group))];
  const ah = d.aboutHeading || { before: 'An engineer who ', em: 'ships', after: ' intelligence.' };

  $('#main').innerHTML = `
  <section class="hero" id="hero">
    <div class="wrap">
      <div class="hero-copy">
        <div class="paper"><span class="live" aria-hidden="true"></span><span>${esc(p.availability)} · ${esc(p.location)}</span></div>
        <h1 aria-label="${esc(p.firstName)} ${esc(p.lastName)}"><span class="line split-mask"><span class="h1a">${esc(p.firstName)}</span></span><span class="line split-mask"><em class="h1b">${esc(p.lastName)}</em></span></h1>
        <div class="title"><span class="tag-ink" id="role">${esc(p.title)}</span><span>${esc(p.subtitle)}</span></div>
        <p class="lede">${esc(p.lede)}</p>
        <dl class="specs">${(p.specs || []).map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl>
        <div class="btns">
          <a class="btn primary magnetic" href="${esc(p.resumeUrl)}" download><span class="fill"></span><span>↓ Download Resume (PDF)</span></a>
          <a class="btn ghost magnetic" href="#projects" data-scroll><span>Read the case studies</span></a>
        </div>
      </div>
      ${PHONE ? '' : `<figure class="nn-fig" id="nnfig">
        <div class="nn-head"><span>fig. 1 · live model</span><span class="state" aria-live="polite">prediction: <b id="nnstate">…</b></span></div>
        <canvas class="nn-canvas" id="nn" tabindex="0" role="img" aria-label="Interactive neural network. Use the up and down arrow keys to choose a skill, Enter to toggle it, and Space to run a forward pass."></canvas>
        <div class="nn-controls">
          <button class="chip-btn" id="nnrun">▶ Run forward pass</button>
          <button class="chip-btn" id="nnauto" aria-pressed="true">Auto-pulse</button>
          <button class="chip-btn" id="nnreset">Reset inputs</button>
        </div>
        <figcaption class="caption"><b>Figure 1.</b> Toggle a skill on the input layer and watch the prediction change. Drag any neuron. Click empty space to fire a pass.</figcaption>
      </figure>`}
    </div>
    <div class="scroll-hint" aria-hidden="true">scroll<i></i></div>
  </section>

  <section id="about">
    <div class="wrap">
      <div class="sec-head"><span class="sec-num">§1</span><h2 class="split">${esc(ah.before)}<em>${esc(ah.em).replace(/ /g, ' ')}</em>${esc(ah.after)}</h2></div>
      <div class="cols3 about-grid">${(d.about || []).map((a, i) => `
        <article class="tilt about-card reveal"><div class="k"><span>${esc(a.k)}</span><span>0${i + 1}</span></div><h3>${esc(a.title)}</h3>${[].concat(a.body).map(t => `<p>${esc(t)}</p>`).join('')}</article>`).join('')}
      </div>
      ${d.aboutQuote ? `<p class="about-quote" id="quote">${esc(d.aboutQuote)}</p>` : ''}
    </div>
  </section>

  <section id="projects">
    <div class="wrap">
      <div class="sec-head"><span class="sec-num">§2</span><h2 class="split">Project <em>showcase</em>.</h2></div>
      ${projects.length ? `<div class="projects">${projects.map((pr, i) => `
        <div class="proj-wrap reveal">
          <button class="proj tilt" data-project="${esc(pr.id)}" data-cursor="open" aria-haspopup="dialog">
            <span class="n">${String(i + 1).padStart(2, '0')}</span>
            <span><h3>${esc(pr.title)}</h3><p>${esc(pr.summary)}</p>
              <span class="tags">${(pr.tags || []).map(t => `<span class="tag">${esc(t)}</span>`).join('')}</span>
              <span class="go">Read case study <i>→</i></span></span>
            <canvas data-spark="${esc(pr.chart?.color || 'acc')}" data-label="${esc(pr.chart?.label || '')}"${pr.chart?.bars ? ` data-bars="${esc(JSON.stringify(pr.chart.bars))}"` : ''} aria-hidden="true"></canvas>
          </button>
          ${pr.liveUrl || pr.repoUrl ? `<div class="proj-links">${pr.liveUrl ? liveLinkHTML(pr, 'pill') : ''}${pr.repoUrl ? repoLinkHTML(pr, 'pill') : ''}</div>` : ''}
        </div>`).join('')}</div>`
      : `<div class="empty">No case studies are published yet. Check back soon.</div>`}
    </div>
  </section>

  <section id="experience">
    <div class="wrap">
      <div class="sec-head"><span class="sec-num">§3</span><h2 class="split">Professional <em>experience</em>.</h2></div>
      ${xp.length ? `<div class="xp-wrap reveal">
        ${xp.length > 1 ? `<div class="xp-tabs" role="tablist" aria-label="Employers">${xp.map((x, i) => `<button class="xp-tab" role="tab" id="xptab${i}" aria-controls="xppanel${i}" aria-selected="${i === 0}" tabindex="${i === 0 ? 0 : -1}"><span class="xp-tab-co">${esc(x.company)}</span><span class="xp-tab-dt">${esc(x.start)} — ${esc(x.end)}</span></button>`).join('')}</div>` : ''}
        ${xp.map((x, i) => `
        <article class="xp"${xp.length > 1 ? ` role="tabpanel" id="xppanel${i}" aria-labelledby="xptab${i}"${i ? ' hidden' : ''}` : ''}>
          <div class="tilt xp-card">
            <div><div class="co">${esc(x.company)}</div><div class="ti">${esc(x.title)}</div><div class="dt">${esc(x.start)} — ${esc(x.end)}</div>
              <div class="tags" style="margin-top:16px">${(x.tech || []).map(t => `<span class="tag">${esc(t)}</span>`).join('')}</div></div>
            <div>
              ${x.projects?.length ? `<h4>Key ${x.projects.length > 1 ? 'projects' : 'project'}</h4>${x.projects.map((p, k) => xpProjectHTML(p, `xpmore${i}p${k}`)).join('')}` : ''}
              <div class="more" id="xpmore${i}">
                ${x.responsibilities?.length ? `<h4>Responsibilities</h4><ul>${x.responsibilities.map(r => `<li>${esc(r)}</li>`).join('')}</ul>` : ''}
                ${x.contributions?.length ? `<h4>${x.projects?.length ? 'Other systems' : 'Significant systems'} &amp; contributions</h4><ul>${x.contributions.map(r => { const k = r.indexOf(': '); return `<li>${k > 0 && k < 70 ? `<strong>${esc(r.slice(0, k))}:</strong> ${esc(r.slice(k + 2))}` : esc(r)}</li>`; }).join('')}</ul>` : ''}
                ${x.achievements?.length ? `<h4>Achievements</h4><ul>${x.achievements.map(r => `<li><span class="hl">${esc(r)}</span></li>`).join('')}</ul>` : ''}
              </div>
              <button class="chip-btn xp-toggle" aria-expanded="false" aria-controls="${[...(x.projects || []).map((p, k) => `xpmore${i}p${k}`), `xpmore${i}`].join(' ')}">+ Show details &amp; responsibilities</button>
            </div>
          </div>
        </article>`).join('')}</div>`
      : `<div class="empty">Experience details are coming soon.</div>`}
    </div>
  </section>

  <section id="skills">
    <div class="wrap">
      <div class="sec-head"><span class="sec-num">§4</span><h2 class="split">Technical <em>skills</em>.</h2></div>
      ${skills.length ? `
      <div class="skills-index" id="skillsgrid">${groups.map(g => { const list = skills.filter(s => s.group === g); return `
        <div class="sk-row reveal">
          <h3 class="sk-group">${esc(g)}<small>${list.length} skills</small></h3>
          <p class="sk-list">${list.map(s => `<span class="skill${s.level >= CORE_SKILL ? ' core' : ''}">${esc(s.name)}${s.level >= CORE_SKILL ? '<span class="sr-only"> (core skill)</span>' : ''}</span>`).join('<span class="sk-sep" aria-hidden="true">·</span> ')}</p>
        </div>`; }).join('')}
      </div>
      <p class="caption skill-legend"><b>Bold</b> = core skills I use daily.</p>`
      : `<div class="empty">Skills will be listed here soon.</div>`}
    </div>
  </section>

  ${research.length ? `<section id="research">
    <div class="wrap">
      <div class="sec-head"><span class="sec-num">§5</span><h2 class="split">Published <em>research</em>.</h2></div>
      ${research.map(researchHTML).join('')}
    </div>
  </section>` : ''}

  ${awards.length ? `<section id="achievements">
    <div class="wrap">
      <div class="sec-head"><span class="sec-num">§6</span><h2 class="split">Awards &amp; <em>achievements</em>.</h2></div>
      ${awards.map(awardHTML).join('')}
    </div>
  </section>` : ''}

  <section id="contact">
    <div class="wrap contact">
      <div>
        <div class="sec-head" style="grid-template-columns:1fr;margin-bottom:24px"><span class="sec-num">§7</span><h2 class="split">Let's <em>connect</em>.</h2></div>
        <p style="color:#45423b;margin-bottom:24px">${esc(p.availability)}. Have something in mind? Let's talk.</p>
        <div class="links">${(p.links || []).map(l => `<a href="${esc(l.url)}" target="_blank" rel="noopener" data-cursor="visit"><span>${esc(l.label)}</span><span>${esc(l.handle)}</span><span class="arrow">↗</span></a>`).join('')}</div>
        <button class="chip-btn copy" id="copyemail" data-email="${esc(p.email)}">Copy email address</button>
      </div>
      <div>
        <form id="contactform" novalidate>
          <div class="field"><label for="f-name">Your name</label><input id="f-name" name="name" required minlength="2" maxlength="100" placeholder="Grace Hopper" autocomplete="name"><span class="err" id="e-name"></span></div>
          <div class="field"><label for="f-email">Email</label><input id="f-email" name="email" type="email" required maxlength="200" placeholder="grace@company.com" autocomplete="email"><span class="err" id="e-email"></span></div>
          <div class="field"><label for="f-company">Company <span style="opacity:.6">(optional)</span></label><input id="f-company" name="company" maxlength="120" placeholder="Where you're hiring" autocomplete="organization"></div>
          <div class="field"><label for="f-msg">Message</label><textarea id="f-msg" name="message" required minlength="10" maxlength="5000" placeholder="We'd like to talk about…"></textarea><span class="count" id="count">0 / 5000</span><span class="err" id="e-message"></span></div>
          <div class="hp" aria-hidden="true"><label>Website<input name="website" tabindex="-1" autocomplete="off"></label></div>
          <button class="btn primary magnetic" type="submit" id="send"><span class="fill"></span><span class="spinner" aria-hidden="true"></span><span id="sendlabel">Send message →</span></button>
          <div class="form-status" id="formstatus" role="status" aria-live="polite"></div>
        </form>
        <div class="success" id="success" tabindex="-1">
          <svg viewBox="0 0 56 56" aria-hidden="true"><circle cx="28" cy="28" r="26" fill="none" stroke="#1d8a52" stroke-width="2"/><path d="M17 29 l7 7 l15 -16" fill="none" stroke="#1d8a52" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/></svg>
          <h3>Message received.</h3><p>Thanks for reaching out. I'll respond to <b id="sentto"></b> shortly.</p>
          <button class="chip-btn" id="again">Send another message</button>
        </div>
      </div>
    </div>
  </section>`;

  document.querySelector('body > footer')?.remove();
  document.body.insertAdjacentHTML('beforeend', `<footer><span>© 2026 ${esc(p.firstName)} ${esc(p.lastName)} </span><button id="totop">↑ Back to top</button></footer>`);
}

/* =========================================================
   3. INTERACTIONS + MOTION
   ========================================================= */
function init() {
  if ($('#nn')) initNeuralNet();
  initField();
  initNav();
  if (FINE && !REDUCE) { initCursor(); initMagnetic(); initTilt(); }
  initHeroIntro();
  initScrollMotion();
  initSparklines();
  initProjects();
  initLive();
  initExperience();

  initContact();
  $('#totop').addEventListener('click', () => scrollToTarget(0));
  // keyboard safety net: if focus lands in content that hasn't been scroll-revealed yet, show it now
  document.addEventListener('focusin', e => {
    const r = e.target.closest('.reveal, #csbody section');
    if (r && +getComputedStyle(r).opacity < 1) gsap.to(r, { opacity: 1, y: 0, duration: 0.3, overwrite: true });
  });
  ScrollTrigger.refresh();
}

/* ---------- hero neural network ---------- */
let NN;
function initNeuralNet() {
  const state = $('#nnstate');
  NN = NeuralNet($('#nn'), {
    reduceMotion: REDUCE,
    inputs: ['Python', 'LLMs', 'RAG', 'Agents', 'Systems'],
    outputs: ['AI Engineer', 'ML Researcher', 'Backend Dev'],
    // logits per role over [Python, LLMs, RAG, Agents, Systems]
    outputWeights: [[1, 1.6, 1.5, 1.4, 1.1], [1.2, 1.3, 0.3, 0.4, -0.6], [0.8, -0.6, -0.2, 0, 1.8]],
    onState: ({ label, p }) => {
      const txt = `${label} (${p.toFixed(2)})`;
      if (REDUCE) state.textContent = txt;
      else gsap.to(state, { duration: 0.6, scrambleText: { text: txt, chars: '01', speed: 0.6 }, overwrite: true });
    },
  });
  $('#nnrun').addEventListener('click', () => NN.forward());
  $('#nnreset').addEventListener('click', () => NN.reset());
  $('#nnauto').addEventListener('click', e => { const on = e.currentTarget.getAttribute('aria-pressed') !== 'true'; e.currentTarget.setAttribute('aria-pressed', on); NN.setAuto(on); });
}

/* ---------- background token field (reacts to scroll velocity + pointer) ---------- */
function initField() {
  if (REDUCE) return;
  const cv = $('#field'), ctx = cv.getContext('2d');
  const words = ['attn', '∑', 'q·k', 'softmax', 'emb', '∇', 'token', 'ŷ', 'θ', 'RAG', '<s>', '0.82', 'logits', 'kv', 'top-k'];
  const P = Array.from({ length: 90 }, () => ({ x: Math.random(), y: Math.random() * 4, z: 0.3 + Math.random() * 0.7, w: gsap.utils.random(words) }));
  let sy = scrollY, vel = 0, mx = 0, my = 0, run = true;
  const fit = () => { const d = Math.min(devicePixelRatio, 2); cv.width = innerWidth * d; cv.height = innerHeight * d; ctx.setTransform(d, 0, 0, d, 0, 0); };
  fit(); addEventListener('resize', fit);
  addEventListener('pointermove', e => { mx = e.clientX / innerWidth - 0.5; my = e.clientY / innerHeight - 0.5; }, { passive: true });
  ScrollTrigger.create({ start: 0, end: 'max', onUpdate: s => (vel = gsap.utils.clamp(-3000, 3000, s.getVelocity())) });
  document.addEventListener('visibilitychange', () => { run = !document.hidden; if (run) gsap.ticker.add(f); else gsap.ticker.remove(f); });
  function f() {
    sy += (scrollY - sy) * 0.08; vel *= 0.92;
    ctx.clearRect(0, 0, innerWidth, innerHeight);
    const H = innerHeight, stretch = 1 + Math.abs(vel) / 1500;
    for (const p of P) {
      const y = gsap.utils.wrap(-H * 0.5, H * 3.5, p.y * H - sy * p.z * 0.6 + my * 30 * p.z);
      if (y < -20 || y > H + 20) continue;
      ctx.globalAlpha = p.z * 0.35; ctx.fillStyle = p.z > 0.8 ? '#e8452c' : '#6b675e';
      ctx.font = `${10 + p.z * 8}px "IBM Plex Mono"`;
      ctx.save(); ctx.translate(p.x * innerWidth + mx * 40 * p.z, y); ctx.scale(1, stretch); ctx.fillText(p.w, 0, 0); ctx.restore();
    }
  }
  gsap.ticker.add(f);
}

/* ---------- nav: smooth scroll, active pill, progress, token counter ---------- */
// sections land with their heading just under the nav (not their top padding), so each one fits on screen
function scrollToTarget(t) {
  const el = typeof t === 'string' ? ($(t + ' > .wrap') || $(t)) : t;
  gsap.to(window, { duration: REDUCE ? 0 : 1.1, scrollTo: { y: el, offsetY: typeof t === 'string' ? 76 : 60 }, ease: 'power3.inOut' });
}
// scroll to a section and move keyboard focus to it (instant skips the animation, e.g. on page load)
function goToSection(id, instant) {
  const target = $(id); if (!target) return;
  if (instant) {
    const el = id === '#hero' ? null : ($(id + ' > .wrap') || target);
    scrollTo(0, el ? el.getBoundingClientRect().top + scrollY - 76 : 0);
  } else scrollToTarget(id === '#hero' ? 0 : id);
  target.setAttribute('tabindex', '-1');
  setTimeout(() => target.focus({ preventScroll: true }), instant || REDUCE ? 0 : 1100);
}

function initNav() {
  // every section jump is a history entry, so Back / Forward move between sections instead of leaving the site
  if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
  document.addEventListener('click', e => {
    const a = e.target.closest('a[data-scroll]'); if (!a) return;
    e.preventDefault(); const id = a.getAttribute('href');
    if (location.hash !== id && !(id === '#hero' && !location.hash)) history.pushState({ section: id }, '', id);
    goToSection(id);
  });
  // small screens: the section links live in a drop-down menu
  const nav = $('.nav'), menuBtn = $('#menubtn');
  const setMenu = open => {
    nav.classList.toggle('menu-open', open);
    menuBtn.setAttribute('aria-expanded', open);
    $('.menu-txt', menuBtn).textContent = open ? 'Close' : 'Menu';
  };
  menuBtn.addEventListener('click', () => setMenu(!nav.classList.contains('menu-open')));
  $('#navlinks').addEventListener('click', e => { if (e.target.closest('a')) setMenu(false); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && nav.classList.contains('menu-open')) { setMenu(false); menuBtn.focus(); } });
  document.addEventListener('click', e => { if (nav.classList.contains('menu-open') && !e.target.closest('.nav')) setMenu(false); });
  matchMedia('(min-width: 1001px)').addEventListener('change', e => e.matches && setMenu(false));
  addEventListener('popstate', () => {
    setMenu(false);
    // Back with a case study (or a diagram inside it) open just closes it and stays put
    if (AXV.open) closeViewer();
    if (!$('#cs').hidden) { closeCase(); return; }
    goToSection(location.hash && $(location.hash) ? location.hash : '#hero');
  });
  // opened with a section in the URL (shared link or reload): land there once the page is built
  if (location.hash && /^#[\w-]+$/.test(location.hash) && $(location.hash)) requestAnimationFrame(() => goToSection(location.hash, true));
  gsap.to('#prog', { scaleX: 1, ease: 'none', scrollTrigger: { start: 0, end: 'max', scrub: 0.3 } });
  const tok = $('#tok');
  ScrollTrigger.create({ start: 0, end: 'max', onUpdate: s => (tok.textContent = Math.round(s.progress * 2048)) });
  const pill = $('.nav .pill'), links = $$('#navlinks a');
  const movePill = a => {
    links.forEach(l => l.classList.toggle('on', l === a));
    if (!a) return gsap.to(pill, { opacity: 0, duration: 0.3 });
    gsap.to(pill, { x: a.offsetLeft, scaleX: a.offsetWidth / 100, opacity: 1, duration: REDUCE ? 0 : 0.5, ease: 'power3.out' });
  };
  ['about', 'projects', 'experience', 'skills', 'research', 'achievements', 'contact'].filter(id => $('#' + id)).forEach(id => ScrollTrigger.create({
    trigger: '#' + id, start: 'top 50%', end: 'bottom 50%',
    onToggle: self => self.isActive && movePill(links.find(l => l.getAttribute('href') === '#' + id)),
  }));
  ScrollTrigger.create({ trigger: '#hero', start: 'top top', end: 'bottom 50%', onEnterBack: () => movePill(null) });
}

/* ---------- custom cursor (quickTo) ---------- */
function initCursor() {
  document.documentElement.classList.add('has-cursor');
  gsap.set('.cursor', { autoAlpha: 0 });
  addEventListener('pointermove', () => gsap.to('.cursor', { autoAlpha: 1, duration: 0.3 }), { once: true });
  document.documentElement.addEventListener('pointerleave', () => gsap.to('.cursor', { autoAlpha: 0, duration: 0.2 }));
  document.documentElement.addEventListener('pointerenter', () => gsap.to('.cursor', { autoAlpha: 1, duration: 0.2 }));
  const dx = gsap.quickTo('.cursor-dot', 'x', { duration: 0.12, ease: 'power3' }), dy = gsap.quickTo('.cursor-dot', 'y', { duration: 0.12, ease: 'power3' });
  const rx = gsap.quickTo('.cursor-ring', 'x', { duration: 0.45, ease: 'power3' }), ry = gsap.quickTo('.cursor-ring', 'y', { duration: 0.45, ease: 'power3' });
  addEventListener('pointermove', e => { dx(e.clientX); dy(e.clientY); rx(e.clientX); ry(e.clientY); }, { passive: true });
  const ring = $('.cursor-ring'), label = $('.cursor-label');
  document.addEventListener('pointerover', e => {
    const t = e.target.closest('[data-cursor], a, button, input, textarea, canvas');
    if (!t) return;
    const txt = t.dataset.cursor || '';
    gsap.to(ring, { scale: txt ? 1.4 : 1.15, backgroundColor: txt ? '#141414' : 'rgba(0,0,0,0)', borderColor: txt ? '#141414' : '#e8452c', duration: 0.3, overwrite: 'auto' });
    label.textContent = txt; gsap.to(label, { opacity: txt ? 1 : 0, duration: 0.2 });
  });
  document.addEventListener('pointerout', e => {
    if (!e.target.closest('[data-cursor], a, button, input, textarea, canvas')) return;
    gsap.to(ring, { scale: 1, backgroundColor: 'rgba(0,0,0,0)', borderColor: '#141414', duration: 0.3, overwrite: 'auto' });
    gsap.to(label, { opacity: 0, duration: 0.15 });
  });
  document.addEventListener('pointerdown', () => gsap.to(ring, { scale: '*=0.8', duration: 0.15, yoyo: true, repeat: 1 }));
}

/* ---------- magnetic buttons ---------- */
function initMagnetic() {
  $$('.magnetic').forEach(el => {
    const xTo = gsap.quickTo(el, 'x', { duration: 0.4, ease: 'power3' }), yTo = gsap.quickTo(el, 'y', { duration: 0.4, ease: 'power3' });
    el.addEventListener('pointermove', e => { const r = el.getBoundingClientRect(); xTo((e.clientX - r.left - r.width / 2) * 0.3); yTo((e.clientY - r.top - r.height / 2) * 0.4); });
    el.addEventListener('pointerleave', () => gsap.to(el, { x: 0, y: 0, duration: 0.8, ease: 'elastic.out(1, 0.35)' }));
  });
}

/* ---------- 3D tilt + glare on cards ---------- */
function initTilt() {
  // #nnfig gets the tilt motion only (no .tilt class, so no glare or border-color change on hover)
  $$('.tilt, #nnfig').forEach(el => {
    gsap.set(el, { transformPerspective: 900 });
    const rx = gsap.quickTo(el, 'rotationX', { duration: 0.5, ease: 'power3' }), ry = gsap.quickTo(el, 'rotationY', { duration: 0.5, ease: 'power3' });
    const amt = el.id === 'nnfig' ? 2 : el.classList.contains('proj') || el.classList.contains('xp-card') ? 3 : 7;
    el.addEventListener('pointermove', e => {
      const r = el.getBoundingClientRect(), px = (e.clientX - r.left) / r.width, py = (e.clientY - r.top) / r.height;
      ry((px - 0.5) * amt * 2); rx(-(py - 0.5) * amt * 2);
      el.style.setProperty('--mx', px * 100 + '%'); el.style.setProperty('--my', py * 100 + '%');
    });
    el.addEventListener('pointerleave', () => { rx(0); ry(0); });
  });
}

/* ---------- hero intro timeline ---------- */
function initHeroIntro() {
  if (REDUCE) return;
  const tl = gsap.timeline({ defaults: { duration: 0.9, ease: 'power4.out' } });
  const a = SplitText.create('.h1a', { type: 'chars' }), b = SplitText.create('.h1b', { type: 'chars' });
  tl.from([...a.chars, ...b.chars], { yPercent: 110, stagger: 0.035, duration: 1.1 })
    .from('.hero .paper', { autoAlpha: 0, y: 12 }, 0.2)
    .from('#role', { duration: 1, scrambleText: { text: '', chars: 'upperCase', speed: 0.4 } }, 0.5)
    .from('.hero .title > span:last-child, .hero .lede', { autoAlpha: 0, y: 18, stagger: 0.08 }, 0.55)
    .from('.specs dt, .specs dd', { autoAlpha: 0, x: -10, stagger: 0.04, duration: 0.5 }, 0.7)
    .from('.hero .btns .btn', { autoAlpha: 0, y: 16, stagger: 0.08 }, 0.85)
    .from('.scroll-hint', { autoAlpha: 0 }, 1.3);
  if ($('#nnfig')) tl
    .from('#nnfig', { autoAlpha: 0, y: 40, rotationX: 8, transformPerspective: 1000, duration: 1.3 }, 0.3)
    .from('.nn-controls .chip-btn', { autoAlpha: 0, y: 8, stagger: 0.06, duration: 0.5 }, 1.1);
}

/* ---------- scroll-driven motion ---------- */
function initScrollMotion() {
  if (REDUCE) { gsap.set('.reveal', { clearProps: 'all' }); return; }

  // hero exits: copy drifts up, network sinks slightly and its layers spread apart
  const heroOut = gsap.timeline({ scrollTrigger: { trigger: '#hero', start: 'top top', end: 'bottom top', scrub: 0.6, onUpdate: s => NN && NN.setSpread(s.progress) } })
    .to('.hero-copy', PHONE ? {} : { yPercent: -18, autoAlpha: 0.2, ease: 'none' }, 0)
    .to('.scroll-hint', { autoAlpha: 0, ease: 'none', duration: 0.2 }, 0);
  // fromTo with explicit start values: a plain .to() would record the intro's mid-tween
  // state (y 40) as its start. No rotation here: the hover tilt owns rotationX/Y.
  if ($('#nnfig')) heroOut.fromTo('#nnfig', { y: 0, scale: 1 }, { y: 80, scale: 0.94, ease: 'none', immediateRender: false }, 0);

  // section headings: lines rise out of a mask
  $$('h2.split').forEach(h => {
    SplitText.create(h, { type: 'lines,words', mask: 'lines', autoSplit: true, onSplit: self =>
      gsap.from(self.words, { yPercent: 110, stagger: 0.05, duration: 1, ease: 'power4.out', scrollTrigger: { trigger: h, start: 'top 85%', once: true } }) });
  });

  // generic card reveals, batched
  // opacity (not autoAlpha): unrevealed content must stay focusable for keyboard users
  gsap.set('.reveal', { opacity: 0, y: 40 });
  ScrollTrigger.batch('.reveal', { start: 'top 88%', once: true, onEnter: els => gsap.to(els, { opacity: 1, y: 0, stagger: 0.1, duration: 0.9, overwrite: true }) });

  // about quote: words "activate" as you read (scrubbed)
  const q = $('#quote') && SplitText.create('#quote', { type: 'words', wordsClass: 'w' });
  if (q) gsap.to(q.words, { color: '#141414', stagger: 0.1, ease: 'none', scrollTrigger: { trigger: '#quote', start: 'top 80%', end: 'bottom 45%', scrub: true } });

  // project numbers parallax
  $$('.proj .n').forEach(n => gsap.fromTo(n, { yPercent: 30 }, { yPercent: -30, ease: 'none', scrollTrigger: { trigger: n.closest('.proj'), start: 'top bottom', end: 'bottom top', scrub: true } }));
}

/* ---------- project sparklines: draw on enter, replay on hover ---------- */
function initSparklines() {
  $$('[data-spark]').forEach(cv => {
    const ctx = cv.getContext('2d'), color = COLORS[cv.dataset.spark] || COLORS.acc, label = cv.dataset.label, seed = color === COLORS.acc ? 4 : 3;
    const bars = cv.dataset.bars ? JSON.parse(cv.dataset.bars) : null;
    const o = { p: REDUCE ? 1 : 0 };
    // before/after bars: one row per metric, grey "before" bar over a coloured "after" bar, each on its own scale
    const drawBars = (w, h) => {
      const ease = t => 1 - Math.pow(1 - Math.min(Math.max(t, 0), 1), 3);
      const top = 22, row = (h - top) / bars.length, bw = w - 4;
      ctx.font = '10px "IBM Plex Mono"'; ctx.textBaseline = 'alphabetic';
      ctx.fillStyle = '#6b675e'; ctx.textAlign = 'left'; ctx.fillText(label, 4, 12);
      // legend
      ctx.textAlign = 'right'; ctx.fillText('after', w - 2, 12);
      const aw = ctx.measureText('after').width; ctx.fillStyle = color; ctx.fillRect(w - aw - 16, 6, 9, 5);
      ctx.fillStyle = '#6b675e'; ctx.fillText('before', w - aw - 22, 12);
      const bwid = ctx.measureText('before').width; ctx.fillStyle = '#cfc8b8'; ctx.fillRect(w - aw - bwid - 36, 6, 9, 5);
      bars.forEach((b, i) => {
        const y = top + i * row, t = o.p * 1.6 - i * 0.2, gb = ease(t), ga = ease(t - 0.25);
        // values: before in grey, after in accent, right-aligned
        ctx.textAlign = 'right'; ctx.fillStyle = ga > 0.98 ? color : '#b9b2a2'; ctx.fillText(b.a, w - 2, y + 9);
        const av = ctx.measureText(b.a).width; ctx.fillStyle = '#6b675e'; ctx.fillText(b.b + ' →', w - av - 7, y + 9);
        // metric name: on narrow cards shrink it (then shorten it) so it never runs into the values
        const room = w - av - 7 - ctx.measureText(b.b + ' →').width - 14;
        let k = b.k, fs = 10;
        while (fs > 8 && ctx.measureText(k).width > room) ctx.font = `${(fs -= 0.5)}px "IBM Plex Mono"`;
        while (k.length > 4 && ctx.measureText(k).width > room) k = k.slice(0, -2).trimEnd() + '…';
        ctx.textAlign = 'left'; ctx.fillStyle = '#34322d'; ctx.fillText(k, 4, y + 9);
        ctx.font = '10px "IBM Plex Mono"';
        const x = 4, s = v => bw * v / b.max;
        ctx.fillStyle = '#ece7dc'; ctx.fillRect(x, y + 13, bw, 4); ctx.fillRect(x, y + 19, bw, 5); // tracks
        ctx.fillStyle = '#cfc8b8'; ctx.fillRect(x, y + 13, s(b.before) * gb, 4);
        if (b.beforeHi != null) { ctx.globalAlpha = 0.45; ctx.fillRect(x, y + 13, s(b.beforeHi) * gb, 4); ctx.globalAlpha = 1; }
        ctx.fillStyle = color;
        if (b.afterHi != null) { // range: solid to the low end, faded to the high end
          ctx.fillRect(x, y + 19, s(b.after) * ga, 5);
          ctx.globalAlpha = 0.35; ctx.fillRect(x, y + 19, s(b.afterHi) * ga, 5); ctx.globalAlpha = 1;
        } else ctx.fillRect(x, y + 19, Math.max(s(b.after), 2) * ga, 5); // zero still shows a 2px tick
      });
      ctx.textAlign = 'left';
    };
    const draw = () => {
      const w = cv.clientWidth, h = cv.clientHeight, d = Math.min(devicePixelRatio, 2);
      if (cv.width !== Math.round(w * d)) { cv.width = Math.round(w * d); cv.height = Math.round(h * d); }
      ctx.setTransform(d, 0, 0, d, 0, 0); ctx.clearRect(0, 0, w, h);
      if (bars) return drawBars(w, h);
      ctx.strokeStyle = '#d9d3c5'; ctx.lineWidth = 1;
      for (let g = 1; g < 4; g++) { ctx.beginPath(); ctx.moveTo(0, h * g / 4); ctx.lineTo(w, h * g / 4); ctx.stroke(); }
      ctx.strokeStyle = color; ctx.lineWidth = 2; ctx.beginPath();
      let lx = 0, ly = 0;
      for (let x = 0; x <= w * o.p; x += 2) {
        const u = x / w, y = h * (0.87 - 0.72 * Math.exp(-u * seed)) + Math.sin(u * 60) * 3 * (1 - u);
        x ? ctx.lineTo(x, y) : ctx.moveTo(x, y); lx = x; ly = y;
      }
      ctx.stroke();
      if (o.p > 0.02) { ctx.fillStyle = color; ctx.beginPath(); ctx.arc(lx, ly, 3.5, 0, Math.PI * 2); ctx.fill(); }
      ctx.font = '10px "IBM Plex Mono"'; ctx.fillStyle = '#6b675e'; ctx.fillText(label, 4, 12);
    };
    draw();
    if (REDUCE) return;
    const play = (dur = 1.6) => gsap.fromTo(o, { p: 0 }, { p: 1, duration: dur, ease: 'power2.out', onUpdate: draw, overwrite: true });
    ScrollTrigger.create({ trigger: cv, start: 'top 90%', once: true, onEnter: () => play() });
    cv.closest('.proj').addEventListener('pointerenter', () => play(1.1));
    addEventListener('resize', draw);
  });
}

/* ---------- case study overlay ---------- */
let csCtx = null, csOpener = null;
function initProjects() {
  // opening adds a history entry (same URL), so Back closes the case study instead of changing section
  $$('[data-project]').forEach(card => card.addEventListener('click', () => { openCase(card); history.pushState({ cs: card.dataset.project }, '', location.href); }));
  $('#csx').addEventListener('click', requestCloseCase);
  initViewer();
  addEventListener('keydown', e => {
    if ($('#cs').hidden || AXV.open) return; // the diagram viewer owns the keyboard while open
    if (e.key === 'Escape') requestCloseCase();
    if (e.key === 'Tab') { // focus trap
      const f = $$('#cs button, #cs a[href], #cs [tabindex="0"]'); if (!f.length) return;
      const first = f[0], last = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  });
}

function archSVG(stages) {
  const n = stages.length, bw = 120, bh = 50, gap = 34, W = n * bw + (n - 1) * gap, H = 116, y = 26;
  let s = `<svg viewBox="-4 0 ${W + 8} ${H}" role="group" aria-label="System architecture">`;
  for (let i = 0; i < n - 1; i++) { const x1 = i * (bw + gap) + bw, x2 = x1 + gap; s += `<path class="wire" id="w${i}" d="M${x1} ${y + bh / 2} L${x2 - 6} ${y + bh / 2}"/><path class="wire" d="M${x2 - 6} ${y + bh / 2 - 4} L${x2} ${y + bh / 2} L${x2 - 6} ${y + bh / 2 + 4}"/>`; }
  stages.forEach((st, i) => { const x = i * (bw + gap);
    s += `<g class="node" tabindex="0" data-i="${i}" aria-label="Stage ${i + 1}: ${esc(st)}"><rect class="box" x="${x}" y="${y}" width="${bw}" height="${bh}" rx="4"/><text x="${x + bw / 2}" y="${y + bh / 2 + 4}" text-anchor="middle">${esc(st)}</text><text x="${x + bw / 2}" y="${y + bh + 22}" text-anchor="middle" style="fill:#6b675e;font-size:10px">0${i + 1}</text></g>`; });
  for (let i = 0; i < n - 1; i++) s += `<circle class="pkt" r="3.5" cx="${i * (bw + gap) + bw}" cy="${y + bh / 2}" data-i="${i}"/>`;
  return s + '</svg>';
}

/* Case-study body blocks. A section body is a string, or an array of:
   "paragraph" | {list:[...]} | {ol:[...]} | {table:{head,rows}, kicker?, compare?} | {note:"..."} | {callout:{label,text}} | {pending:"..."}
   List items written as "Label: text" render the label in bold. */
function labelled(t) {
  const k = t.indexOf(': ');
  return k > 0 && k < 48 ? `<strong>${esc(t.slice(0, k))}:</strong> ${esc(t.slice(k + 2))}` : esc(t);
}
function renderBlocks(body, pr) {
  return [].concat(body ?? []).map(b => {
    if (typeof b === 'string') return `<p>${esc(b)}</p>`;
    if (b.diagrams) return pr?.diagrams?.length ? deckHTML(pr.diagrams) : '';
    if (b.list) return `<ul class="cs-list">${b.list.map(t => `<li>${labelled(t)}</li>`).join('')}</ul>`;
    if (b.ol) return `<ol class="cs-ol">${b.ol.map(t => `<li>${labelled(t)}</li>`).join('')}</ol>`;
    if (b.note) return `<p class="cs-note">${esc(b.note)}</p>`;
    if (b.pending) return `<div class="cs-pending"><span class="dot-pulse" aria-hidden="true"></span>${esc(b.pending)}</div>`;
    if (b.callout) return `<div class="cs-callout"><div class="caption">${esc(b.callout.label)}</div><p>${esc(b.callout.text)}</p></div>`;
    if (b.table) {
      const { head, rows } = b.table;
      return `${b.kicker ? `<div class="cs-kicker">${esc(b.kicker)}</div>` : ''}
        <div class="cs-table-wrap"><table class="cs-table${b.compare || b.results ? ' compare' : ''}">
          <thead><tr>${head.map(h => `<th scope="col">${esc(h)}</th>`).join('')}</tr></thead>
          <tbody>${rows.map(r => `<tr>${r.map((c, i) => i === 0 ? `<th scope="row">${esc(c)}</th>` : `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody>
        </table></div>`;
    }
    return '';
  }).join('');
}

function openCase(card) {
  const pr = DATA.projects.find(p => p.id === card.dataset.project); if (!pr) return;
  csOpener = card;
  const slug = s => 'cs-' + s.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  $('#csbody').innerHTML = `
    <div class="caption">Case study · ${esc((pr.tags || []).join(' · '))}</div>
    <h1 id="cs-title">${esc(pr.title)}</h1>
    <p class="abstract">${esc(pr.abstract)}</p>
    ${pr.liveUrl || pr.repoUrl ? `<div class="cs-live">${pr.liveUrl ? liveLinkHTML(pr, 'cta') : ''}${pr.repoUrl ? repoLinkHTML(pr, 'cta') : ''}</div>` : ''}
    ${pr.sections.map((s, i) => `<section id="${slug(s.h)}"><h3>${String(i + 1).padStart(2, '0')} · ${esc(s.h)}</h3>
      ${/architecture/i.test(s.h) && pr.architecture ? `<div class="arch">${archSVG(pr.architecture)}<p class="caption arch-note" id="archnote">Hover or focus a stage to inspect it. Packets show the request path.</p></div>` : ''}
      ${renderBlocks(s.body, pr)}</section>`).join('')}`;
  $('#cstoc').innerHTML = pr.sections.map((s, i) => `<li><a href="#${slug(s.h)}">${String(i + 1).padStart(2, '0')} ${esc(s.h)}</a></li>`).join('');

  const cs = $('#cs'), scroller = $('#csscroll');
  cs.hidden = false; scroller.scrollTop = 0; document.body.style.overflow = 'hidden';
  const r = card.getBoundingClientRect(), vw = innerWidth, vh = innerHeight;
  const from = `inset(${r.top}px ${vw - r.right}px ${vh - r.bottom}px ${r.left}px round 6px)`;

  csCtx = gsap.context(() => {
    const tl = gsap.timeline();
    tl.fromTo(cs, { clipPath: from }, { clipPath: 'inset(0px 0px 0px 0px round 0px)', duration: REDUCE ? 0 : 0.75, ease: 'power4.inOut' })
      .from('#csbody > *:not(section), .cs-toc', { autoAlpha: 0, y: 30, stagger: 0.06, duration: REDUCE ? 0 : 0.6 }, '-=0.2')
      .from('#csx', { autoAlpha: 0, y: -10, duration: 0.3 }, '<');

    // architecture: draw the wires, then loop packets along them
    if ($('.arch', cs)) {
      tl.from('.arch .wire', { drawSVG: 0, stagger: 0.08, duration: 0.5 }, '-=0.2').from('.arch .node', { autoAlpha: 0, y: 10, stagger: 0.06, duration: 0.4 }, '<');
      if (!REDUCE) {
        const pk = gsap.timeline({ repeat: -1, repeatDelay: 0.4, delay: tl.duration() });
        $$('.arch .pkt').forEach((c, i) => {
          pk.fromTo(c, { attr: { cx: +c.getAttribute('cx') }, autoAlpha: 1 }, { attr: { cx: +c.getAttribute('cx') + 34 }, duration: 0.35, ease: 'none' })
            .to($$('.arch .box')[i + 1], { fill: '#fdeae6', duration: 0.15, yoyo: true, repeat: 1 }, '>-0.05').set(c, { autoAlpha: 0 });
        });
      }
      $$('.arch .node').forEach(g => {
        const show = () => { $('#archnote').textContent = `Stage ${+g.dataset.i + 1} of ${pr.architecture.length}: ${pr.architecture[g.dataset.i]}. ${+g.dataset.i === 0 ? 'Entry point of the request.' : +g.dataset.i === pr.architecture.length - 1 ? 'What the user receives.' : 'An intermediate processing stage.'}`; gsap.to(g, { y: -4, duration: 0.25 }); };
        const hide = () => gsap.to(g, { y: 0, duration: 0.25 });
        g.addEventListener('pointerenter', show); g.addEventListener('focus', show); g.addEventListener('pointerleave', hide); g.addEventListener('blur', hide);
      });
    }

    // sections reveal + table-of-contents scroll-spy inside the overlay's own scroller
    $$('#csbody section').forEach((sec, i) => {
      if (!REDUCE) gsap.from(sec, { opacity: 0, y: 30, duration: 0.7, scrollTrigger: { scroller, trigger: sec, start: 'top 90%', once: true } });
      ScrollTrigger.create({ scroller, trigger: sec, start: 'top 45%', end: 'bottom 45%', onToggle: s => s.isActive && $$('#cstoc a').forEach((a, k) => a.classList.toggle('on', k === i)) });
    });
    // tables: rows slide in; in before/after tables the "after" column pops in once rows land
    if (!REDUCE) $$('.cs-table', cs).forEach(t => {
      const tl2 = gsap.timeline({ scrollTrigger: { scroller, trigger: t, start: 'top 85%', once: true } });
      tl2.from($$('tbody tr', t), { opacity: 0, x: -16, stagger: 0.06, duration: 0.45 });
      if (t.classList.contains('compare')) tl2.from($$('tbody td:last-child', t), { opacity: 0, stagger: 0.06, duration: 0.4 }, 0.3);
    });
    if (!REDUCE) $$('.cs-list li, .cs-ol li', cs).forEach(li => gsap.from(li, { opacity: 0, x: -10, duration: 0.45, scrollTrigger: { scroller, trigger: li, start: 'top 92%', once: true } }));
    $$('#cstoc a').forEach(a => a.addEventListener('click', e => { e.preventDefault(); gsap.to(scroller, { scrollTo: { y: a.getAttribute('href'), offsetY: 40 }, duration: REDUCE ? 0 : 0.8, ease: 'power3.inOut' }); }));

    if (pr.diagrams?.length) { initDeck(pr, scroller); initTocTray(pr); }
  }, cs);
  $('#csx').focus();
}

// closing from the page (✕ / Escape) steps back over the case study's history entry; popstate then closes it
let csClosing = false;
function requestCloseCase() {
  if (csClosing || $('#cs').hidden) return;
  if (history.state && history.state.cs) history.back(); else closeCase();
}
function closeCase() {
  if (csClosing) return;
  csClosing = true;
  const cs = $('#cs'), card = csOpener, r = card.getBoundingClientRect();
  const to = `inset(${r.top}px ${innerWidth - r.right}px ${innerHeight - r.bottom}px ${r.left}px round 6px)`;
  DECK = null;
  gsap.to(cs, { clipPath: to, duration: REDUCE ? 0 : 0.6, ease: 'power4.inOut', onComplete: () => {
    csCtx && csCtx.revert(); csCtx = null;
    cs.hidden = true; csClosing = false; gsap.set(cs, { clearProps: 'clipPath' }); document.body.style.overflow = ''; card.focus({ preventScroll: true });
  } });
}

/* =========================================================
   ARCHITECTURE DIAGRAMS
   - inline deck: a stacked pile that fans out on hover/focus of the section
   - TOC tray: hovering "System architecture" in the contents pops thumbnails
   - viewer: clip-path expands from the clicked card; tabs, zoom, pan, keys
   ========================================================= */
let DECK = null;
const pad2 = i => String(i + 1).padStart(2, '0');

const deckHint = (n, fanned) => !FINE ? `Tap ${n > 1 ? 'a diagram' : 'the diagram'} to open it`
  : fanned ? `Click ${n > 1 ? 'a diagram' : 'the diagram'} to open it`
  : n > 1 ? 'Hover to fan out the diagrams · click one to open it' : 'Hover to preview · click to open the full diagram';

function deckHTML(ds) {
  const single = ds.length === 1;
  return `<div class="ax${single ? ' single' : ''}" id="ax">
    <div class="ax-top"><span class="caption ax-hint"><i class="dot-pulse" aria-hidden="true"></i><span id="axhint">${deckHint(ds.length, false)}</span></span><span class="caption">${ds.length} diagram${single ? '' : 's'}</span></div>
    <div class="ax-deck" id="axdeck">${ds.map((d, i) => `
      <button class="ax-card" data-i="${i}" data-cursor="view" aria-label="Open diagram ${i + 1} of ${ds.length}: ${esc(d.title)}">
        <span class="ax-inner">
          <span class="ax-img"><img src="${esc(d.thumb)}" alt="" loading="lazy" decoding="async"></span>
          <span class="ax-meta"><span class="ax-n">${pad2(i)}</span><span class="ax-t">${esc(d.short)}</span><span class="ax-open" aria-hidden="true">↗</span></span>
        </span>
      </button>`).join('')}
    </div>
  </div>`;
}

function initDeck(pr, scroller) {
  const deck = $('#axdeck'); if (!deck) return;
  const section = deck.closest('section'), cards = $$('.ax-card', deck), n = cards.length;
  const st = { fanned: false, cw: 0, ch: 0, cols: 4 };
  DECK = { relayout: () => layout(true) };

  function geometry() {
    const W = deck.clientWidth, gap = 16;
    if (n === 1) {
      // a single diagram: exactly the card size of a 4-up deck (quarter row, ≤300px, 2:1); "fan" = lift + straighten
      st.cols = 1; st.cw = Math.min(300, (W - 3 * gap) / 4);
      st.ch = Math.round(st.cw / 2) + 46;
      cards[0].style.width = st.cw + 'px'; deck.style.height = st.ch + 24 + 'px';
      return { fan: [{ x: 0, y: 4, rotation: 0, scale: 1 }], stack: [{ x: 0, y: 12, rotation: -2.5, scale: 0.93 }] };
    }
    st.cols = W < 620 ? 2 : Math.min(n, 4);
    st.cw = Math.min(300, (W - (st.cols - 1) * gap) / st.cols);
    st.ch = Math.round(st.cw / 2) + 46; // 2:1 image + meta row
    const rows = Math.ceil(n / st.cols);
    cards.forEach(c => (c.style.width = st.cw + 'px'));
    deck.style.height = rows * st.ch + (rows - 1) * gap + 24 + 'px';
    const fan = cards.map((_, i) => {
      const col = i % st.cols, row = Math.floor(i / st.cols), inRow = Math.min(st.cols, n - row * st.cols);
      return { x: (col - (inRow - 1) / 2) * (st.cw + gap), y: row * (st.ch + gap), rotation: 0, scale: 1 };
    });
    const mid = (rows * st.ch + (rows - 1) * gap - st.ch) / 2;
    const tilt = gsap.utils.distribute({ base: -7, amount: 14 }); // -7° .. +7° across the pile
    const stack = cards.map((c, i) => ({ x: (i - (n - 1) / 2) * 16, y: mid + Math.abs(i - (n - 1) / 2) * 6, rotation: tilt(i, c, cards), scale: 0.9 }));
    return { fan, stack };
  }
  let G = geometry();
  gsap.set(cards, { xPercent: -50, zIndex: i => n - i });
  cards.forEach((c, i) => gsap.set(c, G.stack[i]));

  function layout(instant) {
    G = geometry();
    const to = st.fanned ? G.fan : G.stack;
    gsap.to(cards, { x: i => to[i].x, y: i => to[i].y, rotation: i => to[i].rotation, scale: i => to[i].scale,
      duration: instant || REDUCE ? 0 : 0.7, ease: st.fanned ? 'power3.out' : 'power3.inOut',
      stagger: instant || REDUCE ? 0 : { each: 0.05, from: st.fanned ? 'center' : 'edges' }, overwrite: 'auto' });
  }
  const fan = v => {
    if (st.fanned === v || AXV.open) return;
    st.fanned = v; layout(false);
    $('#axhint') && ($('#axhint').textContent = deckHint(n, v));
    if (v) preloadDiagrams(pr.diagrams);
  };

  if (FINE) {
    section.addEventListener('pointerenter', () => fan(true));
    section.addEventListener('pointerleave', () => fan(false));
  } else {
    // touch: fan out when the section scrolls into view
    ScrollTrigger.create({ scroller, trigger: deck, start: 'top 80%', onEnter: () => fan(true) });
  }
  section.addEventListener('focusin', () => fan(true));
  section.addEventListener('focusout', e => { if (!section.contains(e.relatedTarget)) fan(false); });
  if (REDUCE) fan(true);

  // per-card hover: lift the card, dim the rest (inner wrapper so it never fights the fan transforms)
  cards.forEach((c, i) => {
    const inner = $('.ax-inner', c), img = $('.ax-img img', c);
    const on = () => { if (!st.fanned) return;
      gsap.to(inner, { y: -10, duration: 0.35, overwrite: 'auto' }); gsap.to(img, { scale: n === 1 ? 1.02 : 1.06, duration: 0.6, overwrite: 'auto' });
      gsap.to(cards.filter(o => o !== c), { autoAlpha: 0.55, duration: 0.3, overwrite: 'auto' }); gsap.set(c, { zIndex: 10 }); };
    const off = () => {
      gsap.to(inner, { y: 0, duration: 0.35, overwrite: 'auto' }); gsap.to(img, { scale: 1, duration: 0.5, overwrite: 'auto' });
      gsap.to(cards, { autoAlpha: 1, duration: 0.3, overwrite: 'auto' }); gsap.set(c, { zIndex: n - i }); };
    c.addEventListener('pointerenter', on); c.addEventListener('focus', on);
    c.addEventListener('pointerleave', off); c.addEventListener('blur', off);
    // a mouse click on the still-stacked pile fans it first; keyboard (detail 0) and fanned clicks open directly
    c.addEventListener('click', e => { if (!st.fanned && e.detail > 0 && FINE && !REDUCE) { fan(true); return; } openViewer(pr, i, c); });
  });
}

let resizeT; addEventListener('resize', () => { clearTimeout(resizeT); resizeT = setTimeout(() => DECK && DECK.relayout(), 150); });

function initTocTray(pr) {
  const idx = pr.sections.findIndex(s => /architecture/i.test(s.h)); if (idx < 0) return;
  const li = $$('#cstoc li')[idx]; if (!li) return;
  li.classList.add('has-tray');
  li.insertAdjacentHTML('beforeend', `<div class="toc-tray" role="group" aria-label="Architecture diagrams">
    <div class="caption">Open a diagram</div>
    ${pr.diagrams.map((d, i) => `<button class="tray-item" data-i="${i}"><img src="${esc(d.thumb)}" alt="" loading="lazy"><span><b>${pad2(i)}</b> ${esc(d.short)}</span></button>`).join('')}
  </div>`);
  const tray = $('.toc-tray', li), items = $$('.tray-item', tray);
  gsap.set(tray, { autoAlpha: 0, x: -10 });
  let t, shown = false;
  const show = () => { clearTimeout(t); if (shown) return; shown = true; preloadDiagrams(pr.diagrams);
    gsap.timeline().to(tray, { autoAlpha: 1, x: 0, duration: REDUCE ? 0 : 0.35, overwrite: 'auto' })
      .fromTo(items, { autoAlpha: 0, y: 8 }, { autoAlpha: 1, y: 0, stagger: 0.05, duration: REDUCE ? 0 : 0.3 }, '<0.05'); };
  const hide = () => { t = setTimeout(() => { shown = false; gsap.to(tray, { autoAlpha: 0, x: -10, duration: REDUCE ? 0 : 0.25, overwrite: 'auto' }); }, 180); };
  li.addEventListener('pointerenter', show); li.addEventListener('pointerleave', hide);
  li.addEventListener('focusin', show); li.addEventListener('focusout', e => { if (!li.contains(e.relatedTarget)) hide(); });
  items.forEach(b => b.addEventListener('click', () => { hide(); openViewer(pr, +b.dataset.i, b); }));
}

const PRELOADED = new Set();
function preloadDiagrams(ds) { ds.forEach(d => { if (PRELOADED.has(d.src)) return; PRELOADED.add(d.src); const im = new Image(); im.decoding = 'async'; im.src = d.src; }); }

/* ---------- viewer ---------- */
const AXV = { open: false, pr: null, i: 0, from: null, z: { s: 1, x: 0, y: 0 } };
function initViewer() {
  const v = $('#axv'), stage = $('#axvstage'), pan = $('#axvpan'), img = $('#axvimg');
  gsap.set(pan, { transformOrigin: '0 0' });
  // quickTo needs real single properties: 'scale' is a shorthand, so drive scaleX + scaleY separately
  const qo = { duration: 0.35, ease: 'power3' };
  const qx = gsap.quickTo(pan, 'x', qo), qy = gsap.quickTo(pan, 'y', qo), qsx = gsap.quickTo(pan, 'scaleX', qo), qsy = gsap.quickTo(pan, 'scaleY', qo);
  const qs = s => { qsx(s); qsy(s); };
  const clampS = gsap.utils.clamp(1, 4);

  function apply(instant) {
    const W = stage.clientWidth, H = stage.clientHeight, z = AXV.z;
    z.x = gsap.utils.clamp(W - W * z.s, 0, z.x); z.y = gsap.utils.clamp(H - H * z.s, 0, z.y);
    if (instant || REDUCE) { gsap.killTweensOf(pan); gsap.set(pan, { x: z.x, y: z.y, scaleX: z.s, scaleY: z.s }); } else { qx(z.x); qy(z.y); qs(z.s); }
    $('#axvzoom').textContent = Math.round(z.s * 100) + '%';
    stage.classList.toggle('zoomed', z.s > 1.01);
  }
  // zoom keeping the point (px,py) under the cursor fixed
  function zoomAt(ns, px, py) {
    const z = AXV.z, s2 = clampS(ns);
    if (px == null) { px = stage.clientWidth / 2; py = stage.clientHeight / 2; }
    z.x = px - ((px - z.x) / z.s) * s2; z.y = py - ((py - z.y) / z.s) * s2; z.s = s2; apply();
  }
  AXV.fit = instant => { AXV.z = { s: 1, x: 0, y: 0 }; apply(instant); };

  stage.addEventListener('wheel', e => {
    if (!AXV.open) return; e.preventDefault();
    const r = stage.getBoundingClientRect();
    zoomAt(AXV.z.s * Math.exp(-e.deltaY * 0.0015), e.clientX - r.left, e.clientY - r.top);
  }, { passive: false });
  stage.addEventListener('dblclick', e => {
    const r = stage.getBoundingClientRect();
    if (AXV.z.s > 1.01) AXV.fit(); else zoomAt(2.2, e.clientX - r.left, e.clientY - r.top);
  });
  let drag = null;
  stage.addEventListener('pointerdown', e => {
    if (e.target.closest('button') || AXV.z.s <= 1.01) return;
    drag = { x: e.clientX, y: e.clientY, ox: AXV.z.x, oy: AXV.z.y }; stage.setPointerCapture(e.pointerId); stage.classList.add('dragging');
  });
  stage.addEventListener('pointermove', e => { if (!drag) return; AXV.z.x = drag.ox + e.clientX - drag.x; AXV.z.y = drag.oy + e.clientY - drag.y; apply(true); });
  const endDrag = () => { drag = null; stage.classList.remove('dragging'); };
  stage.addEventListener('pointerup', endDrag); stage.addEventListener('pointercancel', endDrag);

  $$('[data-zoom]', v).forEach(b => b.addEventListener('click', () => { const d = +b.dataset.zoom; d === 0 ? AXV.fit() : zoomAt(AXV.z.s * (d > 0 ? 1.4 : 1 / 1.4)); }));
  $$('[data-step]', v).forEach(b => b.addEventListener('click', () => step(+b.dataset.step)));
  $$('[data-axv-close]', v).forEach(b => b.addEventListener('click', closeViewer));
  img.addEventListener('load', () => gsap.to('#axvload', { autoAlpha: 0, duration: 0.2 }));

  // keyboard: capture phase so the case-study handler never sees these keys
  addEventListener('keydown', e => {
    if (!AXV.open) return;
    const k = e.key; let handled = true;
    if (k === 'Escape') closeViewer();
    else if (k === 'ArrowRight') step(1);
    else if (k === 'ArrowLeft') step(-1);
    else if (k === '+' || k === '=') zoomAt(AXV.z.s * 1.4);
    else if (k === '-' || k === '_') zoomAt(AXV.z.s / 1.4);
    else if (k === '0') AXV.fit();
    else if (k === 'Tab') {
      const f = $$('#axv button, #axv a[href]').filter(x => x.offsetParent !== null), first = f[0], last = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      e.stopImmediatePropagation(); return;
    } else handled = false;
    if (handled) { e.preventDefault(); e.stopImmediatePropagation(); }
  }, true);
}

function renderTabs() {
  const ds = AXV.pr.diagrams;
  $('#axvtabs').innerHTML = ds.map((d, i) => `<button class="axv-tab" role="tab" id="axvtab${i}" data-i="${i}" aria-selected="false" tabindex="-1"><img src="${esc(d.thumb)}" alt=""><span><b>${pad2(i)}</b> ${esc(d.short)}</span></button>`).join('') + '<span class="axv-ink" aria-hidden="true"></span>';
  $$('.axv-tab').forEach(t => {
    t.addEventListener('click', () => show(+t.dataset.i));
    t.addEventListener('keydown', e => { if (e.key === 'Home' || e.key === 'End') { e.preventDefault(); show(e.key === 'Home' ? 0 : ds.length - 1); } });
  });
}

function setActiveTab(i, instant) {
  $$('.axv-tab').forEach((t, k) => { t.setAttribute('aria-selected', k === i); t.tabIndex = k === i ? 0 : -1; t.classList.toggle('on', k === i); });
  const t = $$('.axv-tab')[i]; if (!t) return;
  gsap.to('.axv-ink', { x: t.offsetLeft, scaleX: t.offsetWidth / 100, duration: instant || REDUCE ? 0 : 0.45, ease: 'power3.out', overwrite: true });
}

function fillCaption(d) {
  $('#axvk').textContent = d.kicker; $('#axv-title').textContent = d.title; $('#axvc').textContent = d.caption;
  $('#axvdl').href = d.download || d.src; $('#axvdl').setAttribute('download', (d.download || d.src).split('/').pop());
  $('#axvimg').alt = `${d.kicker}: ${d.title}. ${d.caption}`;
}

function show(i, dir) {
  const ds = AXV.pr.diagrams; i = gsap.utils.wrap(0, ds.length, i);
  if (i === AXV.i && AXV.open && $('#axvimg').getAttribute('src')) { setActiveTab(i); return; }
  dir = dir ?? (Math.sign(i - AXV.i) || 1); AXV.i = i;
  const d = ds[i], img = $('#axvimg');
  setActiveTab(i);
  const swap = () => {
    gsap.set('#axvload', { autoAlpha: img.complete && img.getAttribute('src') === d.src ? 0 : 1 });
    img.src = d.src; fillCaption(d); AXV.fit(true);
    if (img.complete) gsap.set('#axvload', { autoAlpha: 0 });
  };
  if (REDUCE || !img.getAttribute('src')) { swap(); return; }
  gsap.timeline({ defaults: { overwrite: 'auto' } })
    .to([img, '.axv-cap > div'], { autoAlpha: 0, x: -36 * dir, duration: 0.22, ease: 'power2.in' })
    .add(swap)
    .fromTo([img, '.axv-cap > div'], { autoAlpha: 0, x: 36 * dir }, { autoAlpha: 1, x: 0, duration: 0.45, ease: 'power3.out', stagger: 0.05 });
}
const step = d => show(AXV.i + d, d);

function openViewer(pr, i, fromEl) {
  AXV.pr = pr; AXV.from = fromEl; AXV.i = i;
  preloadDiagrams(pr.diagrams);
  const v = $('#axv'), panel = $('#axvpanel');
  $('#axvimg').removeAttribute('src');
  renderTabs();
  v.classList.toggle('single', pr.diagrams.length === 1); // one diagram: no prev/next or tab switching
  $('.axv-help').textContent = `Scroll or ± to zoom · drag to pan · double-click to zoom in${pr.diagrams.length > 1 ? ' · ←/→ to switch' : ''} · Esc to close`;
  v.hidden = false; AXV.open = true;
  show(i);
  setActiveTab(i, true);
  const r = fromEl.getBoundingClientRect(), pr2 = panel.getBoundingClientRect();
  const from = `inset(${r.top - pr2.top}px ${pr2.right - r.right}px ${pr2.bottom - r.bottom}px ${r.left - pr2.left}px round 8px)`;
  gsap.timeline()
    .fromTo('.axv-scrim', { autoAlpha: 0 }, { autoAlpha: 1, duration: REDUCE ? 0 : 0.35 })
    .fromTo(panel, { clipPath: from }, { clipPath: 'inset(0px 0px 0px 0px round 10px)', duration: REDUCE ? 0 : 0.7, ease: 'power4.inOut' }, 0)
    .from('.axv-tab, .axv-tools > *', { opacity: 0, y: -8, stagger: 0.03, duration: REDUCE ? 0 : 0.3 }, REDUCE ? 0 : 0.45)
    .from('.axv-nav', { opacity: 0, scale: 0.8, duration: REDUCE ? 0 : 0.3 }, '<')
    .add(() => setActiveTab(AXV.i, true));
  $$('.axv-tab')[i].focus({ preventScroll: true });
}

function closeViewer() {
  if (!AXV.open) return;
  const v = $('#axv'), panel = $('#axvpanel'), el = AXV.from;
  const r = el && el.isConnected ? el.getBoundingClientRect() : null, pr2 = panel.getBoundingClientRect();
  const visible = r && r.width && r.bottom > 0 && r.top < innerHeight;
  const done = () => { v.hidden = true; AXV.open = false; gsap.set(panel, { clearProps: 'clipPath' }); el && el.isConnected && el.focus({ preventScroll: true }); };
  const tl = gsap.timeline({ onComplete: done });
  tl.to('.axv-scrim', { autoAlpha: 0, duration: REDUCE ? 0 : 0.35 }, 0);
  if (visible) tl.to(panel, { clipPath: `inset(${r.top - pr2.top}px ${pr2.right - r.right}px ${pr2.bottom - r.bottom}px ${r.left - pr2.left}px round 8px)`, duration: REDUCE ? 0 : 0.55, ease: 'power4.inOut' }, 0);
  else tl.to(panel, { autoAlpha: 0, scale: 0.97, duration: REDUCE ? 0 : 0.3, clearProps: 'opacity,visibility,transform' }, 0);
}

/* ---------- live project links ----------
   Plain <a target=_blank> links: the live site always opens directly in a new tab. */
const hostOf = u => { try { return new URL(u).host; } catch { return u; } };
function liveLinkHTML(pr, kind) {
  const url = esc(pr.liveUrl), host = esc(hostOf(pr.liveUrl));
  return kind === 'pill'
    ? `<a class="live-pill" href="${url}" target="_blank" rel="noopener" aria-label="Open the live ${esc(pr.title)} site (${host}) in a new tab"><span class="live-dot" aria-hidden="true"></span><span class="live-txt" data-rest="Live site">Live site</span><span class="live-arr" aria-hidden="true">↗</span></a>`
    : `<a class="btn primary live-cta" href="${url}" target="_blank" rel="noopener"><span class="fill"></span><span class="live-dot" aria-hidden="true"></span><span>Visit the live site</span><span class="live-arr" aria-hidden="true">↗</span></a><span class="live-host">${host}</span>`;
}

// source code links (GitHub repo)
const GH_ICON = '<svg class="gh-ico" viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path fill="currentColor" d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z"/></svg>';
function repoLinkHTML(pr, kind) {
  const url = esc(pr.repoUrl);
  return kind === 'pill'
    ? `<a class="live-pill repo-pill" href="${url}" target="_blank" rel="noopener" data-cursor="code" aria-label="View the ${esc(pr.title)} source code on GitHub (opens in a new tab)">${GH_ICON}<span>GitHub</span><span class="live-arr" aria-hidden="true">↗</span></a>`
    : `<a class="btn ghost repo-cta" href="${url}" target="_blank" rel="noopener">${GH_ICON}<span>View source on GitHub</span><span class="live-arr" aria-hidden="true">↗</span></a>`;
}

function initLive() {
  // card pills: the label decodes into the real hostname on hover
  $$('.live-pill:not(.repo-pill)').forEach(a => {
    const txt = $('.live-txt', a), host = hostOf(a.href);
    const to = t => (REDUCE ? (txt.textContent = t) : gsap.to(txt, { duration: 0.5, scrambleText: { text: t, chars: 'lowerCase', speed: 0.8 }, overwrite: true }));
    a.addEventListener('pointerenter', () => to(host)); a.addEventListener('focus', () => to(host));
    a.addEventListener('pointerleave', () => to(txt.dataset.rest)); a.addEventListener('blur', () => to(txt.dataset.rest));
  });
}

/* ---------- experience: expand details with Flip ---------- */
function initExperience() {
  // employer tabs: one job visible at a time (arrow keys move between tabs)
  const tabs = $$('.xp-tab');
  const select = (t, focus) => {
    tabs.forEach(x => {
      const on = x === t, panel = $('#' + x.getAttribute('aria-controls'));
      x.setAttribute('aria-selected', on); x.tabIndex = on ? 0 : -1; panel.hidden = !on;
      if (on && !REDUCE) gsap.fromTo(panel, { autoAlpha: 0, y: 12 }, { autoAlpha: 1, y: 0, duration: 0.45, ease: 'power3.out' });
    });
    if (focus) t.focus();
    ScrollTrigger.refresh();
  };
  tabs.forEach((t, i) => {
    t.addEventListener('click', () => select(t));
    t.addEventListener('keydown', e => {
      const k = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
      if (k) { e.preventDefault(); select(tabs[(i + k + tabs.length) % tabs.length], true); }
      else if (e.key === 'Home' || e.key === 'End') { e.preventDefault(); select(tabs[e.key === 'Home' ? 0 : tabs.length - 1], true); }
    });
  });

  $$('.xp-toggle').forEach(btn => btn.addEventListener('click', () => {
    const xp = btn.closest('.xp'), state = Flip.getState('.xp, .xp-card, #skills');
    const open = !xp.classList.contains('open');
    xp.classList.toggle('open', open);
    btn.setAttribute('aria-expanded', open);
    btn.innerHTML = open ? '− Hide details' : '+ Show details &amp; responsibilities';
    Flip.from(state, { duration: REDUCE ? 0 : 0.6, ease: 'power3.inOut', nested: true, onComplete: () => ScrollTrigger.refresh() });
    if (open && !REDUCE) gsap.from($$('.more li', xp), { autoAlpha: 0, x: -12, stagger: 0.05, duration: 0.4, delay: 0.25 });
  }));
}

/* ---------- contact: validation + real POST with loading / success / error ---------- */
function initContact() {
  const form = $('#contactform'), btn = $('#send'), label = $('#sendlabel'), status = $('#formstatus'), msg = $('#f-msg');
  const rules = {
    name: v => (v.trim().length >= 2 ? '' : 'Please enter your name.'),
    email: v => (/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v.trim()) ? '' : 'Please enter a valid email address.'),
    message: v => (v.trim().length >= 10 ? '' : 'A few more words, please (10+ characters).'),
  };
  const setErr = (name, text) => {
    const f = form.elements[name], wrap = f.closest('.field');
    wrap.classList.toggle('invalid', !!text); $('#e-' + name).textContent = text;
    f.setAttribute('aria-invalid', !!text); if (text) f.setAttribute('aria-describedby', 'e-' + name);
    if (text && !REDUCE) gsap.fromTo(f, { x: -6 }, { x: 0, duration: 0.5, ease: 'elastic.out(1, 0.3)' });
  };
  Object.keys(rules).forEach(n => form.elements[n].addEventListener('blur', e => e.target.value && setErr(n, rules[n](e.target.value))));
  msg.addEventListener('input', () => { $('#count').textContent = `${msg.value.length} / 5000`; });

  form.addEventListener('submit', async e => {
    e.preventDefault(); status.className = 'form-status'; status.textContent = '';
    const data = Object.fromEntries(new FormData(form));
    let bad = null;
    Object.keys(rules).forEach(n => { const t = rules[n](data[n] || ''); setErr(n, t); if (t && !bad) bad = n; });
    if (bad) { form.elements[bad].focus(); return; }

    btn.disabled = true; btn.classList.add('sending');
    if (REDUCE) label.textContent = 'Sending…'; else gsap.to(label, { duration: 0.5, scrambleText: { text: 'Sending…', chars: '01' } });
    try {
      const ctrl = new AbortController(), t = setTimeout(() => ctrl.abort(), 10000);
      const res = await fetch('/api/contact', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data), signal: ctrl.signal });
      clearTimeout(t);
      const out = await res.json().catch(() => ({}));
      if (!res.ok || !out.ok) {
        if (out.fields) Object.entries(out.fields).forEach(([k, v]) => setErr(k, v));
        throw new Error(out.error || `Request failed (${res.status})`);
      }
      $('#sentto').textContent = data.email;
      const tl = gsap.timeline();
      tl.to(form, { autoAlpha: 0, y: -20, duration: REDUCE ? 0 : 0.4, onComplete: () => { form.style.display = 'none'; $('#success').style.display = 'block'; } })
        .fromTo('#success', { autoAlpha: 0, y: 20 }, { autoAlpha: 1, y: 0, duration: REDUCE ? 0 : 0.5 })
        .from('#success circle, #success path', { drawSVG: 0, duration: REDUCE ? 0 : 0.6, stagger: 0.2 }, '<0.1')
        .add(() => $('#success').focus());
      form.reset(); $('#count').textContent = '0 / 5000';
    } catch (err) {
      status.className = 'form-status error';
      status.textContent = (err.name === 'AbortError' ? 'The server took too long to respond.' : err.message) + ' Please try again, or email me directly.';
      if (!REDUCE) gsap.fromTo(status, { autoAlpha: 0, y: 6 }, { autoAlpha: 1, y: 0, duration: 0.4 });
    } finally {
      btn.disabled = false; btn.classList.remove('sending');
      gsap.killTweensOf(label); label.textContent = 'Send message →';
    }
  });

  $('#again').addEventListener('click', () => {
    gsap.to('#success', { autoAlpha: 0, duration: REDUCE ? 0 : 0.3, onComplete: () => {
      $('#success').style.display = 'none'; form.style.display = '';
      gsap.fromTo(form, { autoAlpha: 0, y: 20 }, { autoAlpha: 1, y: 0, duration: REDUCE ? 0 : 0.5 }); form.elements.name.focus();
    } });
  });

  $('#copyemail').addEventListener('click', async e => {
    const b = e.currentTarget, email = b.dataset.email;
    let txt = 'Copied ✓';
    try { await navigator.clipboard.writeText(email); } catch { txt = email; }
    if (REDUCE) b.textContent = txt; else gsap.to(b, { duration: 0.5, scrambleText: { text: txt, chars: '01' } });
    setTimeout(() => { if (REDUCE) b.textContent = 'Copy email address'; else gsap.to(b, { duration: 0.5, scrambleText: { text: 'Copy email address', chars: '01' } }); }, 1800);
  });
}

boot();
