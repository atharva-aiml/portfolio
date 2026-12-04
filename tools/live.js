const puppeteer = require('puppeteer-core');
const wait = ms => new Promise(r => setTimeout(r, ms));
const W = +(process.env.W || 1440), H = +(process.env.H || 900);
(async () => {
  const b = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new', args: ['--hide-scrollbars'] });
  const p = await b.newPage(); const errs = [];
  p.on('pageerror', e => errs.push(e.message));
  p.on('console', m => m.type() === 'error' && !/vercel\.app|frame|third-party/i.test(m.text()) && errs.push(m.text()));
  await p.setViewport({ width: W, height: H });
  const shot = n => p.screenshot({ path: `../shots/site/${W}-live-${n}.png` });
  await p.goto('http://localhost:5173/', { waitUntil: 'networkidle0' }); await wait(2500);
  const y = await p.$eval('#projects', e => e.offsetTop);
  for (let s = 0; s <= y + 60; s += 200) { await p.evaluate(v => scrollTo(0, v), s); await wait(50); }
  await p.evaluate(v => scrollTo(0, v), y + 60); await wait(1600);
  await p.mouse.move(5, 5); await shot('1-cards');

  // hover the pill -> hostname scramble
  await p.hover('.live-pill[data-live="legal-ai"]'); await wait(900);
  console.log('pill hover text:', await p.$eval('.live-pill[data-live="legal-ai"] .live-txt', e => e.textContent)); await shot('2-pill-hover');

  // plain click -> preview window
  await p.click('.live-pill[data-live="legal-ai"]'); await wait(1300); await shot('3-booting');
  console.log('preview open:', await p.evaluate(() => !document.querySelector('#lv').hidden), '| url bar:', await p.$eval('#lvurl', e => e.textContent));
  // wait for the iframe to load the live site
  for (let k = 0; k < 30; k++) { if (await p.$eval('#lvboot', e => getComputedStyle(e).visibility === 'hidden')) break; await wait(500); }
  console.log('iframe loaded (boot hidden):', await p.$eval('#lvboot', e => getComputedStyle(e).visibility === 'hidden'), '| slow msg shown:', await p.$eval('#lvslow', e => !e.hidden));
  await wait(1500); await shot('4-live-desktop');
  await p.keyboard.press('Escape'); await wait(1000);
  console.log('closed:', await p.evaluate(() => document.querySelector('#lv').hidden), '| iframe unloaded:', await p.$eval('#lvif', e => e.getAttribute('src')), '| focus back on pill:', await p.evaluate(() => document.activeElement.classList.contains('live-pill')));

  // case study CTA for DISA
  await p.click('[data-project="disa"]'); await wait(1800); await p.mouse.move(5, 5); await shot('6-cs-cta');
  await p.click('.cs-live a[data-live]'); await wait(900);
  for (let k = 0; k < 30; k++) { if (await p.$eval('#lvboot', e => getComputedStyle(e).visibility === 'hidden')) break; await wait(500); }
  await wait(1500); await shot('7-disa-live');
  console.log('disa url bar:', await p.$eval('#lvurl', e => e.textContent));
  await p.keyboard.press('Escape'); await wait(1000);
  console.log('Esc closed only preview, case still open:', await p.evaluate(() => document.querySelector('#lv').hidden && !document.querySelector('#cs').hidden));
  await p.keyboard.press('Escape'); await wait(900);

  // modifier click opens a real new tab and no preview
  const before = (await b.pages()).length;
  await p.keyboard.down('Control'); await p.click('.live-pill[data-live="disa"]'); await p.keyboard.up('Control'); await wait(1500);
  console.log('ctrl+click new tab:', (await b.pages()).length > before, '| preview stayed closed:', await p.evaluate(() => document.querySelector('#lv').hidden));
  console.log(errs.length ? errs : 'no errors');
  await b.close();
})();
