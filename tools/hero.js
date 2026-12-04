const puppeteer = require('puppeteer-core');
const wait = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const b = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new', args: ['--hide-scrollbars'] });
  for (const [w, h] of [[1440, 900], [1280, 800]]) {
    const p = await b.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('console', m => m.type() === 'error' && errs.push(m.text()));
    await p.setViewport({ width: w, height: h });
    await p.goto('http://localhost:5173/', { waitUntil: 'networkidle0' }); await wait(3500);
    await p.screenshot({ path: `../shots/site/${w}-hero-atharva.png` });
    console.log(w, await p.$eval('.btn.primary', a => a.getAttribute('href')), errs.length ? errs : 'no errors');
    await p.close();
  }
  await b.close();
})();
