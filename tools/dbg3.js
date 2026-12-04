const puppeteer = require('puppeteer-core');
const wait = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const b = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new' });
  const p = await b.newPage(); await p.setViewport({ width: 1440, height: 900 });
  p.on('pageerror', e => console.log('pageerror', e.message));
  await p.goto('http://localhost:5173/', { waitUntil: 'networkidle0' }); await wait(2000);
  await p.evaluate(() => scrollTo(0, document.querySelector('#projects').offsetTop)); await wait(800);
  await p.click('[data-project="legal-ai"]'); await wait(1500);
  const state = () => p.evaluate(() => ({ active: document.activeElement.className + ' ' + (document.activeElement.dataset.i ?? ''), open: AXV.open, hidden: document.querySelector('#axv').hidden, title: document.querySelector('#axv-title').textContent }));
  await p.focus('.ax-card[data-i="0"]'); await wait(900);
  console.log('after focus', await state());
  await p.keyboard.press('Enter'); await wait(1500);
  console.log('after enter', await state());
  await b.close();
})();
