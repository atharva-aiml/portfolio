const puppeteer = require('puppeteer-core');
const wait = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const b = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new' });
  const p = await b.newPage(); await p.setViewport({ width: 1440, height: 900 });
  p.on('console', m => console.log('console:', m.text())); p.on('pageerror', e => console.log('pageerror', e.message));
  await p.setRequestInterception(true);
  let fail = true;
  p.on('request', r => (fail && r.url().endsWith('/api/content')) ? r.respond({ status: 503, body: '{}' }) : r.continue());
  await p.goto('http://localhost:5173/'); await wait(1200);
  fail = false; await p.click('#retry'); await wait(3000);
  console.log('after retry: boot hidden', await p.$eval('#boot', x => x.hidden), 'err hidden', await p.$eval('#booterr', x => x.hidden), 'hero', !!(await p.$('#hero')));
  await p.evaluate(() => { const y = document.querySelector('#projects').offsetTop; scrollTo(0, y); }); await wait(2500);
  console.log(await p.evaluate(() => ScrollTrigger.getAll().filter(t => t.trigger && t.trigger.matches && t.trigger.matches('[data-spark]')).map(t => [t.start, t.end, t.progress, t.isActive, scrollY])));
  await b.close();
})();
