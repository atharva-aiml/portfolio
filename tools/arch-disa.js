const puppeteer = require('puppeteer-core');
const wait = ms => new Promise(r => setTimeout(r, ms));
const W = +(process.env.W || 1440), H = +(process.env.H || 900);
(async () => {
  const b = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new', args: ['--hide-scrollbars'] });
  const p = await b.newPage(); const errs = [];
  p.on('pageerror', e => errs.push(e.message)); p.on('console', m => m.type() === 'error' && errs.push(m.text()));
  await p.setViewport({ width: W, height: H });
  const shot = n => p.screenshot({ path: `../shots/site/${W}-disa-arch-${n}.png` });
  await p.goto('http://localhost:5173/', { waitUntil: 'networkidle0' }); await wait(2500);
  await p.evaluate(() => scrollTo(0, document.querySelector('#projects').offsetTop)); await wait(1200);
  await p.click('[data-project="disa"]'); await wait(1800);
  await p.mouse.move(W - 5, H - 5);
  const target = await p.$eval('#cs-system-architecture', e => e.offsetTop - 80);
  for (let s = 0; s < target;) { s = Math.min(target, s + 200); await p.$eval('#csscroll', (e, v) => (e.scrollTop = v), s); await wait(50); }
  await wait(1500); await shot('1-rest');
  console.log('cards:', await p.$$eval('.ax-card', c => c.length), 'hint:', await p.$eval('#axhint', e => e.textContent));

  const c = await p.$eval('.ax-card', e => { const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
  await p.mouse.move(c.x, c.y, { steps: 8 }); await wait(1200); await shot('2-hover');
  console.log('hover hint:', await p.$eval('#axhint', e => e.textContent));
  await p.mouse.click(c.x, c.y); await wait(1700); await shot('3-viewer');
  console.log('viewer:', await p.$eval('#axv-title', e => e.textContent), '| nav hidden:', await p.$eval('.axv-nav.next', e => getComputedStyle(e).display === 'none'));
  await p.keyboard.press('ArrowRight'); await wait(500);
  console.log('ArrowRight keeps same diagram:', await p.$eval('#axv-title', e => e.textContent));
  const st = await p.$eval('#axvstage', e => { const r = e.getBoundingClientRect(); return { x: r.left + r.width * 0.62, y: r.top + r.height * 0.55 }; });
  await p.mouse.move(st.x, st.y); for (let k = 0; k < 4; k++) { await p.mouse.wheel({ deltaY: -200 }); await wait(80); }
  await wait(800); console.log('zoom:', await p.$eval('#axvzoom', e => e.textContent)); await shot('4-zoomed');
  await p.keyboard.press('Escape'); await wait(900);
  console.log('viewer closed:', await p.evaluate(() => document.querySelector('#axv').hidden), '| case open:', await p.evaluate(() => !document.querySelector('#cs').hidden));
  await p.hover('#cstoc li.has-tray > a'); await wait(800); await shot('5-tray');
  await p.click('.tray-item[data-i="0"]'); await wait(1500);
  console.log('tray opened viewer:', await p.evaluate(() => !document.querySelector('#axv').hidden));
  await p.keyboard.press('Escape'); await wait(900);
  console.log(errs.length ? errs : 'no errors');
  await b.close();
})();
