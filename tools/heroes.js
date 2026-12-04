// Screenshots every hero template at rest and in its key interaction states.
const puppeteer = require('puppeteer-core');
const path = require('path'), fs = require('fs');
const wait = ms => new Promise(r => setTimeout(r, ms));
const OUT = path.resolve(__dirname, '../shots/heroes'); fs.mkdirSync(OUT, { recursive: true });
const BASE = 'file:///' + path.resolve(__dirname, '../hero-templates').replace(/\\/g, '/') + '/';
const W = +(process.env.W || 1440), H = +(process.env.H || 900), only = process.argv[2];

const centerOf = (p, sel) => p.$eval(sel, e => { const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
const canvasPt = (p, sel, fx, fy) => p.$eval(sel, (e, a) => { const r = e.getBoundingClientRect(); return { x: r.left + r.width * a[0], y: r.top + r.height * a[1] }; }, [fx, fy]);

const RUNS = {
  '1-rag': async (p, s) => { await wait(6500); await s('a-answer');
    const st = await p.evaluate(() => { const r = document.querySelector('#cv').getBoundingClientRect(); return { x: r.left + q.x * r.width, y: r.top + q.y * r.height, w: r.width, h: r.height, l: r.left, t: r.top }; });
    await p.mouse.move(st.x, st.y); await p.mouse.down(); await p.mouse.move(st.l + st.w * .74, st.t + st.h * .7, { steps: 14 }); await p.mouse.up(); await wait(400); await s('b-drag');
    await p.click('#qs .chip:nth-child(2)'); await wait(5500); await s('c-disa'); },
  '2-graph': async (p, s) => { await wait(3500); await s('a-rest');
    const n = await p.evaluate(() => { const r = document.querySelector('#cv').getBoundingClientRect(), x = nodes.find(n => n.id === 'RAG'); return { x: r.left + x.x, y: r.top + x.y }; });
    await p.mouse.move(n.x, n.y); await wait(500); await s('b-hover');
    const d = await p.evaluate(() => { const r = document.querySelector('#cv').getBoundingClientRect(), x = nodes.find(n => n.id === 'Legal AI'); return { x: r.left + x.x, y: r.top + x.y }; });
    await p.mouse.click(d.x, d.y); await wait(1400); await s('c-project'); },
  '3-agent': async (p, s) => { await wait(4200); await s('a-running'); await wait(5000); await s('b-done');
    await p.click('#tasks .chip:nth-child(2)'); await wait(5500); await p.click('#svg .node:nth-of-type(7)').catch(() => {}); await wait(400); await s('c-disa-task'); },
  '4-tokens': async (p, s) => { await wait(8000); await s('a-decoded');
    const t = await centerOf(p, '#toks .tok:nth-child(11)'); await p.mouse.move(t.x, t.y); await wait(700); await s('b-hover');
    await p.click('[data-h="0"]'); await wait(700); await s('c-head1'); },
  '5-extract': async (p, s) => { await wait(1800); await s('a-scanning'); await wait(3200); await s('b-validated');
    await p.hover('.ln[data-k="total"]'); await wait(300); await s('c-link');
    await p.click('[data-doc="contract"]'); await wait(4800); await s('d-contract'); },
  '6-galaxy': async (p, s) => { await wait(3200); await s('a-clusters');
    const pt = await p.evaluate(() => { const r = document.querySelector('#cv').getBoundingClientRect(), x = pts.find(q => q.label === 'RAG'); return { x: r.left + x.sx, y: r.top + x.sy }; });
    await p.mouse.move(pt.x, pt.y); await wait(250); await p.mouse.move(pt.x + 1, pt.y); await wait(250); await s('b-hover');
    await p.mouse.move(10, 10); await p.click('[data-shape="name"]'); await wait(2400); await s('c-initials'); },
  '7-particles': async (p, s) => { await wait(2600); await s('a-word');
    const c = await canvasPt(p, '#cv', .5, .5); await p.mouse.move(c.x - 60, c.y); await p.mouse.move(c.x + 40, c.y, { steps: 10 }); await wait(150); await s('b-push');
    await p.mouse.move(10, 10); await p.click('#words .chip:nth-child(2)'); await wait(2200); await s('c-rag'); },
  '8-heatmap': async (p, s) => { await wait(2200); await s('a-semantic');
    const c = await p.evaluate(() => { const r = document.querySelector('#cv').getBoundingClientRect(), g = geo(); return { x: r.left + g.x0 + 11.5 * g.c, y: r.top + g.y0 + 10.5 * g.c }; });
    await p.mouse.move(c.x, c.y); await wait(400); await s('b-hover');
    await p.mouse.move(10, 10); await p.click('#heads .chip:nth-child(1)'); await wait(1600); await s('c-prevtoken'); },
};

(async () => {
  const b = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new', args: ['--hide-scrollbars', '--allow-file-access-from-files'] });
  for (const [name, run] of Object.entries(RUNS)) {
    if (only && !name.startsWith(only)) continue;
    const p = await b.newPage(); const errs = [];
    p.on('pageerror', e => errs.push(e.message)); p.on('console', m => m.type() === 'error' && errs.push(m.text()));
    await p.setViewport({ width: W, height: H });
    await p.goto(BASE + name + '.html', { waitUntil: 'networkidle0' });
    await run(p, tag => p.screenshot({ path: `${OUT}/${W}-${name}-${tag}.png` }));
    console.log(name.padEnd(12), errs.length ? 'ERRORS: ' + errs.join(' | ') : 'ok');
    await p.close();
  }
  await b.close();
})();
