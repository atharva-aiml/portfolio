// Drives the real site in Chrome and screenshots every key screen + interaction state.
const puppeteer = require('puppeteer-core');
const path = require('path'), fs = require('fs');
const OUT = path.resolve(__dirname, '../shots/site'); fs.mkdirSync(OUT, { recursive: true });
const URL = 'http://localhost:5173/';
const W = +(process.env.W || 1440), H = +(process.env.H || 900);
const wait = ms => new Promise(r => setTimeout(r, ms));
const only = process.argv[2];

(async () => {
  const browser = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new', args: ['--hide-scrollbars'] });
  const newPage = async () => {
    const page = await browser.newPage(); const errs = [];
    page.on('pageerror', e => errs.push('pageerror: ' + e.message));
    page.on('console', m => m.type() === 'error' && errs.push('console: ' + m.text()));
    await page.setViewport({ width: W, height: H });
    page.errs = errs; return page;
  };
  const shot = (page, name) => page.screenshot({ path: `${OUT}/${W}-${name}.png` });
  const glide = async (page, sel, off = 0) => {
    const y = await page.$eval(sel, (el, o) => el.getBoundingClientRect().top + scrollY + o, off);
    for (let s = await page.evaluate(() => scrollY); Math.abs(s - y) > 1;) { s += Math.sign(y - s) * Math.min(200, Math.abs(y - s)); await page.evaluate(v => scrollTo(0, v), s); await wait(50); }
    await wait(1300);
  };

  if (!only || only === 'states') {
    // loading state: hold the content request
    let p = await newPage(); await p.setRequestInterception(true);
    p.on('request', r => r.url().endsWith('/api/content') ? setTimeout(() => r.continue(), 4000) : r.continue());
    p.goto(URL); await wait(1500); await shot(p, '00-loading'); await p.close();
    // error state: content service down
    p = await newPage(); await p.setRequestInterception(true);
    p.on('request', r => r.url().endsWith('/api/content') ? r.respond({ status: 503, body: '{}' }) : r.continue());
    await p.goto(URL); await wait(1200); await shot(p, '00-error');
    // retry recovers
    p.removeAllListeners('request'); await p.setRequestInterception(false);
    await p.click('#retry'); await wait(2500);
    console.log('retry recovered:', await p.$eval('#boot', b => b.hidden) && !!(await p.$('#hero')));
    await p.close();
  }

  const page = await newPage();
  await page.goto(URL, { waitUntil: 'networkidle0' }); await wait(3200);
  await shot(page, '01-hero');

  // hover a hidden neuron (tooltip + highlighted edges)
  const box = await page.$eval('#nn', c => { const r = c.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; });
  // toggle LLMs, RAG, Agents off -> prediction should change
  for (const i of [1, 2, 3]) {
    // input layer x = 20% width; rows centred
    const pos = await page.evaluate(i => { const c = document.querySelector('#nn'); const r = c.getBoundingClientRect(); const top = r.height * .1, bot = r.height * .88, gap = Math.min((bot - top) / 4, r.height * .13), mid = (top + bot) / 2; return { x: r.left + r.width * .2, y: r.top + mid + (i - 2) * gap }; }, i);
    await page.mouse.click(pos.x, pos.y); await wait(250);
  }
  await wait(1200);
  console.log('prediction after toggling LLMs/RAG/Agents off:', await page.$eval('#nnstate', e => e.textContent));
  const hp = await page.evaluate(() => { const c = document.querySelector('#nn'); const r = c.getBoundingClientRect(); const top = r.height * .1, bot = r.height * .88, gap = Math.min((bot - top) / 6, r.height * .13), mid = (top + bot) / 2; return { x: r.left + r.width * (.2 + .4 / 3), y: r.top + mid + gap }; });
  await page.mouse.move(hp.x, hp.y); await wait(500);
  await shot(page, '02-hero-interact');
  await page.click('#nnreset'); await wait(1200);
  console.log('prediction after reset:', await page.$eval('#nnstate', e => e.textContent));

  await glide(page, '#about', -40); await shot(page, '03-about');
  await page.hover('.about-card:nth-child(2)'); await wait(600); await shot(page, '03b-about-hover');
  await glide(page, '#quote', -300); await shot(page, '03c-quote');
  await glide(page, '#projects', -40); await page.mouse.move(5, 5); await wait(400); await shot(page, '04-projects');
  await page.hover('.proj'); await wait(1300); await shot(page, '04b-project-hover');

  // case study
  await page.click('.proj'); await wait(1800); await shot(page, '05-casestudy');
  await page.evaluate(() => document.querySelector('#csscroll').scrollTo(0, 560)); await wait(1500);
  await page.hover('.arch .node:nth-of-type(3)').catch(() => {}); await wait(400); await shot(page, '05b-casestudy-arch');
  await page.keyboard.press('Escape'); await wait(1000);
  console.log('case study closed:', await page.$eval('#cs', c => c.hidden), 'focus back on card:', await page.evaluate(() => document.activeElement.matches('.proj')));

  await glide(page, '#experience', -40); await shot(page, '06-experience');
  await page.click('.xp-toggle'); await wait(1200); await shot(page, '06b-experience-open');

  await glide(page, '#skills', -40); await shot(page, '07-skills');
  await page.hover('.skill[data-name="RAG"]'); await wait(600); await shot(page, '07b-skills-hover');
  await page.mouse.move(5, 5);
  await page.click('[data-filter="AI / ML"]'); await wait(1300); await shot(page, '07c-skills-filter');

  await glide(page, '#contact', -40);
  await page.click('#send'); await wait(700); await shot(page, '08-contact-validation');
  await page.type('#f-name', 'Test Recruiter'); await page.type('#f-email', 'recruiter@example.com'); await page.type('#f-msg', 'Hello! We would love to chat about an AI Engineer role.');
  // server error state
  await page.setRequestInterception(true);
  const fail = r => r.url().endsWith('/api/contact') ? r.respond({ status: 500, contentType: 'application/json', body: JSON.stringify({ ok: false, error: 'Could not save your message.' }) }) : r.continue();
  page.on('request', fail);
  await page.click('#send'); await wait(900); await shot(page, '08b-contact-error');
  page.off('request', fail); await page.setRequestInterception(false);
  // keyboard focus visible on submit
  await page.focus('#f-msg'); await page.keyboard.press('Tab'); await wait(300); await shot(page, '08c-contact-focus');
  // real success
  await page.click('#send'); await wait(1800); await shot(page, '09-contact-success');

  console.log(page.errs.length ? page.errs.join('\n') : 'no console errors');
  await browser.close();
})();
