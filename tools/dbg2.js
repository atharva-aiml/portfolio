const puppeteer = require('puppeteer-core');
const wait = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const b = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new' });
  const p = await b.newPage(); await p.setViewport({ width: 1440, height: 900 });
  await p.goto('http://localhost:5173/', { waitUntil: 'networkidle0' }); await wait(2500);
  for (let y = 0; y < 1700; y += 200) { await p.evaluate(v => scrollTo(0, v), y); await wait(60); }
  await wait(2500);
  console.log(await p.evaluate(() => [...document.querySelectorAll('[data-spark]')].map(c => { const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i]) n++; return [c.width, c.height, c.clientWidth, n]; })));
  await b.close();
})();
