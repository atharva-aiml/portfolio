// Real-browser screenshots of each template at key scroll positions + interaction states.
const puppeteer = require('puppeteer-core');
const path = require('path'), fs = require('fs');
const OUT = path.resolve(__dirname, '../shots'); fs.mkdirSync(OUT, {recursive: true});
const files = process.argv.slice(2).length ? process.argv.slice(2) : ['a-latent-space', 'b-attention', 'c-signal-flow'];
const W = +(process.env.W || 1440), H = +(process.env.H || 900);
const wait = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  const browser = await puppeteer.launch({
    executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless: 'new', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--hide-scrollbars'],
  });
  for (const f of files) {
    const page = await browser.newPage();
    const errs = [];
    page.on('pageerror', e => errs.push(e.message));
    page.on('console', m => m.type() === 'error' && errs.push(m.text()));
    await page.setViewport({width: W, height: H});
    await page.goto('file:///' + path.resolve(__dirname, '../templates', f + '.html').replace(/\\/g, '/'), {waitUntil: 'networkidle0'});
    await wait(1800);
    const tag = `${f}-${W}`;
    await page.screenshot({path: `${OUT}/${tag}-1-hero.png`});
    // scroll gradually so ScrollTrigger reveals fire
    const shoot = async (sel, name, off = 0) => {
      const y = await page.$eval(sel, (el, o) => el.getBoundingClientRect().top + scrollY + o, off);
      for (let s = await page.evaluate(() => scrollY); Math.abs(s - y) > 1; ) { s += Math.sign(y - s) * Math.min(250, Math.abs(y - s)); await page.evaluate(v => scrollTo(0, v), s); await wait(60); }
      await wait(1500); await page.screenshot({path: `${OUT}/${tag}-${name}.png`});
    };
    await shoot('#about', '2-about');
    await shoot('#projects', '3-projects');
    await shoot('#experience', '4-experience');
    await shoot('#skills', '5-skills');
    await shoot('#contact', '6-contact');
    // keyboard focus state on the contact email field + submit button
    await page.focus('#contact input[type=email]'); await page.keyboard.type('recruiter@company.com');
    await page.keyboard.press('Tab'); await page.keyboard.press('Tab'); await wait(300);
    await page.screenshot({path: `${OUT}/${tag}-7-focus.png`});
    // open case study
    await page.evaluate(() => document.querySelector('[data-cs]').click()); await wait(900);
    await page.screenshot({path: `${OUT}/${tag}-8-casestudy.png`});
    console.log(f, errs.length ? 'ERRORS: ' + errs.join(' | ') : 'no console errors');
    await page.close();
  }
  await browser.close();
})();
