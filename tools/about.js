const puppeteer = require('puppeteer-core');
const wait = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const b = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new', args: ['--hide-scrollbars'] });
  for (const [w, h] of [[1440, 900], [1280, 800]]) {
    const p = await b.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('console', m => m.type() === 'error' && errs.push(m.text()));
    await p.setViewport({ width: w, height: h });
    await p.goto('http://localhost:5173/', { waitUntil: 'networkidle0' }); await wait(2500);
    const y = await p.$eval('#about', e => e.offsetTop);
    for (let s = 0; s <= y + 40; s += 150) { await p.evaluate(v => scrollTo(0, v), s); await wait(50); }
    await p.evaluate(v => scrollTo(0, v), y + 40); await wait(1800);
    await p.screenshot({ path: `../shots/site/${w}-about-atharva.png` });
    console.log(w, errs.length ? errs : 'no errors');
    await p.close();
  }
  await b.close();
})();
