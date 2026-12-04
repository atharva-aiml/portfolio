const puppeteer = require('puppeteer-core');
const wait = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const b = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new', args: ['--hide-scrollbars'] });
  for (const [w, h] of [[1440, 900], [1280, 800]]) {
    const p = await b.newPage(); const errs = [];
    p.on('pageerror', e => errs.push(e.message)); p.on('console', m => m.type() === 'error' && errs.push(m.text()));
    await p.setViewport({ width: w, height: h });
    await p.goto('http://localhost:5173/', { waitUntil: 'networkidle0' }); await wait(2500);
    const go = async sel => {
      const y = await p.$eval(sel, e => e.getBoundingClientRect().top + scrollY - 70);
      for (let s = await p.evaluate(() => scrollY); Math.abs(s - y) > 1;) { s += Math.sign(y - s) * Math.min(200, Math.abs(y - s)); await p.evaluate(v => scrollTo(0, v), s); await wait(50); }
      await wait(1500);
    };
    await go('#experience'); await p.mouse.move(5, 5);
    await p.screenshot({ path: `../shots/site/${w}-xp-1.png` });
    await go('.xp:nth-of-type(2)'); await p.screenshot({ path: `../shots/site/${w}-xp-2.png` });
    const btns = await p.$$('.xp-toggle');
    await btns[1].click(); await wait(1200); await p.mouse.move(5, 5);
    await go('.xp:nth-of-type(2)'); await p.screenshot({ path: `../shots/site/${w}-xp-2-open.png` });
    console.log(w, 'expanded:', await p.$eval('.xp:nth-of-type(2) .xp-toggle', x => x.getAttribute('aria-expanded')), errs.length ? errs : 'no errors');
    await p.close();
  }
  await b.close();
})();
