const puppeteer = require('puppeteer-core');
const wait = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const b = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new' });
  const p = await b.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('console', m => m.type() === 'error' && errs.push(m.text()));
  await p.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
  await p.setViewport({ width: 1280, height: 800 });
  await p.goto('http://localhost:5173/', { waitUntil: 'networkidle0' }); await wait(1500);
  await p.evaluate(() => scrollTo(0, document.querySelector('#projects').offsetTop)); await wait(600);
  await p.screenshot({ path: '../shots/site/1280-10-reduced-motion.png' });
  console.log('hidden reveals:', await p.evaluate(() => [...document.querySelectorAll('.reveal')].filter(e => getComputedStyle(e).visibility === 'hidden' || +getComputedStyle(e).opacity < 1).length), errs.length ? errs : 'no errors');
  await b.close();
})();
