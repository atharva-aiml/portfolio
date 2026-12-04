const puppeteer = require('puppeteer-core');
const wait = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const b = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new', args: ['--hide-scrollbars'] });
  const p = await b.newPage(); await p.setViewport({ width: 1440, height: 900 });
  await p.goto('http://localhost:5173/', { waitUntil: 'networkidle0' }); await wait(2000);
  await p.evaluate(() => scrollTo(0, document.querySelector('#projects').offsetTop)); await wait(800);
  await p.click('[data-project="legal-ai"]'); await wait(1500);
  await p.evaluate(() => document.querySelector('.ax-card[data-i="2"]').focus()); await wait(500);
  await p.keyboard.press('Enter'); await wait(1800);
  const info = () => p.evaluate(() => { const pan = document.querySelector('#axvpan'), img = document.querySelector('#axvimg'), st = document.querySelector('#axvstage');
    return { t: getComputedStyle(pan).transform, origin: getComputedStyle(pan).transformOrigin, z: { ...AXV.z }, img: [img.complete, img.naturalWidth, img.clientWidth, img.clientHeight, getComputedStyle(img).opacity, getComputedStyle(img).visibility], stage: [st.clientWidth, st.clientHeight] }; });
  console.log('fit', JSON.stringify(await info()));
  await p.click('[data-zoom="1"]'); await wait(800);
  console.log('zoom+', JSON.stringify(await info()));
  await p.screenshot({ path: '../shots/site/dbg-zoom.png' });
  await b.close();
})();
