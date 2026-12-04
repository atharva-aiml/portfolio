const puppeteer = require('puppeteer-core'), path = require('path');
const BASE = 'file:///' + path.resolve(__dirname, '../hero-templates').replace(/\\/g, '/') + '/';
(async () => {
  const b = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new' });
  for (const n of process.argv.slice(2)) {
    const p = await b.newPage(); const out = [];
    p.on('pageerror', e => out.push('pageerror: ' + e.message)); p.on('console', m => out.push(m.type() + ': ' + m.text()));
    p.on('requestfailed', r => out.push('requestfailed: ' + r.url()));
    await p.goto(BASE + n + '.html', { waitUntil: 'networkidle0' }); await new Promise(r => setTimeout(r, 1500));
    console.log(n, out.length ? out : 'clean'); await p.close();
  }
  await b.close();
})();
