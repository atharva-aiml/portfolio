const puppeteer = require('puppeteer-core');
const wait = ms => new Promise(r => setTimeout(r, ms));
const ID = process.argv[2] || 'legal-ai', TAG = ID === 'legal-ai' ? 'legal' : ID;
(async () => {
  const b = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new', args: ['--hide-scrollbars'] });
  for (const [w, h] of [[1440, 900], [1280, 800]]) {
    const p = await b.newPage(); const errs = [];
    p.on('pageerror', e => errs.push(e.message)); p.on('console', m => m.type() === 'error' && errs.push(m.text()));
    await p.setViewport({ width: w, height: h });
    await p.goto('http://localhost:5173/', { waitUntil: 'networkidle0' }); await wait(2500);
    await p.evaluate(() => scrollTo(0, document.querySelector('#projects').offsetTop)); await wait(1200);
    await p.click(`[data-project="${ID}"]`); await wait(1800); await p.mouse.move(5, 5);
    await p.screenshot({ path: `../shots/site/${w}-cs-${TAG}-0.png` });
    const secs = await p.$$eval('#csbody section', s => s.map(x => x.id));
    const shots = { 'cs-why-the-problem-matters': 1, 'cs-system-architecture': 2, 'cs-technology-choices-reasoning': 3, 'cs-evaluation-measurable-results': 4, 'cs-what-i-would-improve-next': 5 };
    for (const id of secs) {
      // scroll gradually inside the overlay so per-item reveals fire
      const target = await p.$eval('#' + id, e => e.offsetTop - 70);
      for (let s = await p.$eval('#csscroll', e => e.scrollTop); s < target;) { s = Math.min(target, s + 180); await p.$eval('#csscroll', (e, v) => (e.scrollTop = v), s); await wait(60); }
      await wait(1400);
      if (shots[id]) await p.screenshot({ path: `../shots/site/${w}-cs-${TAG}-${shots[id]}.png` });
    }
    const hidden = await p.$$eval('#csbody li, #csbody tr, #csbody td', els => els.filter(e => getComputedStyle(e).visibility === 'hidden' || +getComputedStyle(e).opacity < 0.99).length);
    console.log(w, 'sections:', secs.length, 'still-hidden items:', hidden, errs.length ? errs : 'no errors');
    await p.close();
  }
  await b.close();
})();
