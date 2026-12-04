const puppeteer = require('puppeteer-core');
const wait = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const b = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new', args: ['--hide-scrollbars'] });
  const p = await b.newPage(); await p.setViewport({ width: 1440, height: 900 });
  await p.goto('http://localhost:5173/', { waitUntil: 'networkidle0' }); await wait(2000);
  const y = await p.$eval('#contact', e => e.offsetTop);
  for (let s = 0; s <= y; s += 300) { await p.evaluate(v => scrollTo(0, v), s); await wait(40); }
  await p.evaluate(v => scrollTo(0, v), y - 40); await wait(1500);
  await p.type('#f-name', 'Portfolio Test');
  await p.type('#f-email', 'test-sender@example.com');
  await p.type('#f-company', 'Delivery check');
  await p.type('#f-msg', 'This is a one-time test of the portfolio contact form email delivery via Resend. You can delete it.');
  const resp = p.waitForResponse(r => r.url().endsWith('/api/contact'));
  await p.click('#send');
  const r = await resp; console.log('POST /api/contact ->', r.status());
  await wait(1800); await p.mouse.move(5, 5);
  await p.screenshot({ path: '../shots/site/1440-contact-email-sent.png' });
  console.log('success screen shown:', await p.$eval('#success', e => getComputedStyle(e).display !== 'none'));
  await b.close();
})();
