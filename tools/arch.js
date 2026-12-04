const puppeteer = require('puppeteer-core');
const wait = ms => new Promise(r => setTimeout(r, ms));
const W = +(process.env.W || 1440), H = +(process.env.H || 900);
(async () => {
  const b = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new', args: ['--hide-scrollbars'] });
  const p = await b.newPage(); const errs = [];
  p.on('pageerror', e => errs.push(e.message)); p.on('console', m => m.type() === 'error' && errs.push(m.text()));
  await p.setViewport({ width: W, height: H });
  const shot = n => p.screenshot({ path: `../shots/site/${W}-arch-${n}.png` });
  await p.goto('http://localhost:5173/', { waitUntil: 'networkidle0' }); await wait(2500);
  await p.evaluate(() => scrollTo(0, document.querySelector('#projects').offsetTop)); await wait(1200);
  await p.click('[data-project="legal-ai"]'); await wait(1800);
  await p.mouse.move(W - 5, H - 5);
  const target = await p.$eval('#cs-system-architecture', e => e.offsetTop - 80);
  for (let s = 0; s < target;) { s = Math.min(target, s + 200); await p.$eval('#csscroll', (e, v) => (e.scrollTop = v), s); await wait(50); }
  await wait(1500); await shot('1-stacked');

  // hover the section -> fan out
  const deck = await p.$eval('#axdeck', e => { const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + 20 }; });
  await p.mouse.move(deck.x, deck.y - 60); await wait(1200); await shot('2-fanned');
  // hover third card -> lift
  const c3 = await p.$eval('.ax-card[data-i="2"]', e => { const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
  await p.mouse.move(c3.x, c3.y, { steps: 6 }); await wait(800); await shot('3-card-hover');

  // click -> viewer
  await p.mouse.click(c3.x, c3.y); await wait(1600); await shot('4-viewer');
  console.log('viewer open:', await p.evaluate(() => !document.querySelector('#axv').hidden), 'title:', await p.$eval('#axv-title', e => e.textContent));
  // wheel zoom at a point
  const st = await p.$eval('#axvstage', e => { const r = e.getBoundingClientRect(); return { x: r.left + r.width * 0.3, y: r.top + r.height * 0.6 }; });
  await p.mouse.move(st.x, st.y); for (let k = 0; k < 4; k++) { await p.mouse.wheel({ deltaY: -200 }); await wait(80); }
  await wait(700); console.log('zoom:', await p.$eval('#axvzoom', e => e.textContent)); await shot('5-zoomed');
  // drag pan
  await p.mouse.down(); await p.mouse.move(st.x + 200, st.y + 80, { steps: 8 }); await p.mouse.up(); await wait(500);
  // next diagram via keyboard
  await p.keyboard.press('ArrowRight'); await wait(1200);
  console.log('after ArrowRight:', await p.$eval('#axv-title', e => e.textContent), 'zoom reset:', await p.$eval('#axvzoom', e => e.textContent));
  await shot('6-next');
  // Esc closes the viewer only
  await p.keyboard.press('Escape'); await wait(900);
  console.log('viewer closed:', await p.evaluate(() => document.querySelector('#axv').hidden), 'case study still open:', await p.evaluate(() => !document.querySelector('#cs').hidden));

  // TOC tray
  await p.hover('#cstoc li.has-tray > a'); await wait(800); await shot('7-toc-tray');
  await p.click('.tray-item[data-i="3"]'); await wait(1500);
  console.log('from tray opened:', await p.$eval('#axv-title', e => e.textContent));
  await shot('8-viewer-from-tray');
  console.log('tray viewer: active =', await p.evaluate(() => document.activeElement.className));
  await p.keyboard.press('Escape'); await wait(900);
  console.log('after tray Esc: viewer hidden', await p.evaluate(() => document.querySelector('#axv').hidden), 'cs hidden', await p.evaluate(() => document.querySelector('#cs').hidden));

  // keyboard only: focus first card, Enter opens
  await p.mouse.move(W - 5, 5); await wait(600);
  await p.focus('.ax-card[data-i="0"]'); await wait(900);
  console.log('before Enter: active =', await p.evaluate(() => document.activeElement.className + ' ' + (document.activeElement.dataset.i ?? '')), 'AXV.open =', await p.evaluate(() => AXV.open));
  await p.keyboard.press('Enter'); await wait(1500);
  console.log('keyboard open:', await p.$eval('#axv-title', e => e.textContent), 'focus on tab:', await p.evaluate(() => document.activeElement.classList.contains('axv-tab')));
  await p.keyboard.press('Escape'); await wait(900);
  console.log('focus returned to card:', await p.evaluate(() => document.activeElement.classList.contains('ax-card')));
  await p.keyboard.press('Escape'); await wait(900);
  console.log('case study closed:', await p.evaluate(() => document.querySelector('#cs').hidden));
  console.log(errs.length ? errs : 'no errors');
  await b.close();
})();
