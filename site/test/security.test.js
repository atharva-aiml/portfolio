// Security regression tests for server.js. Zero dependencies: run with `node --test site/test/`.
// Each suite starts the real server on a free port with email disabled and a throwaway data folder,
// so no email is ever sent and the real data/messages.json is never touched.
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const http = require('node:http');
const net = require('node:net');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SITE = path.join(__dirname, '..');

const freePort = () => new Promise((resolve, reject) => {
  const s = net.createServer().once('error', reject).listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); });
});

async function startServer(extraEnv = {}) {
  const port = await freePort();
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'portfolio-test-'));
  const env = { ...process.env, PORT: String(port), RESEND_API_KEY: '', CONTACT_TO: '', DATA_DIR: dataDir, TRUST_PROXY: '', PUBLIC_HOST: '', HOST: '', MESSAGE_RETENTION_DAYS: '', ...extraEnv };
  const proc = spawn(process.execPath, ['server.js'], { cwd: SITE, env, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = '';
  proc.stdout.on('data', c => { log += c; });
  proc.stderr.on('data', c => { log += c; });
  await new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('server did not start:\n' + log)), 10000);
    // wait for the second startup line, which states whether email is enabled
    proc.stdout.on('data', () => { if (log.includes('Contact form:')) { clearTimeout(t); resolve(); } });
    proc.once('exit', code => { clearTimeout(t); reject(new Error(`server exited (${code}):\n${log}`)); });
  });
  if (!/RESEND_API_KEY not set/.test(log)) { proc.kill(); throw new Error('refusing to test: server started with email enabled'); }
  return { port, dataDir, proc, log: () => log,
    stop: () => { proc.kill(); fs.rmSync(dataDir, { recursive: true, force: true }); } };
}

// Raw request: http.request sends the path exactly as given (fetch would normalise "..", "%2e" and "//").
function request(port, { method = 'GET', path: p = '/', headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, method, path: p, headers, agent: false }, res => {
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        let json; try { json = JSON.parse(text); } catch { /* not json */ }
        resolve({ status: res.statusCode, headers: res.headers, text, json });
      });
    });
    req.on('error', reject);
    req.setTimeout(10000, () => req.destroy(new Error('request timed out')));
    if (body !== undefined) req.write(body);
    req.end();
  });
}

let ipCounter = 1;
const nextIp = () => { const n = ipCounter++; return `198.18.${(n >> 8) & 255}.${n & 255}`; };
const postContact = (port, data, { ip = nextIp(), type = 'application/json', raw } = {}) =>
  request(port, { method: 'POST', path: '/api/contact', headers: { 'Content-Type': type, 'X-Forwarded-For': ip }, body: raw ?? JSON.stringify(data) });
const VALID = { name: 'Grace Hopper', email: 'grace@example.com', company: 'Navy', message: 'Hello, are you open to new roles?' };
const readMessages = dir => JSON.parse(fs.readFileSync(path.join(dir, 'messages.json'), 'utf8'));

describe('server security (TRUST_PROXY=1)', () => {
  let s;
  before(async () => { s = await startServer({ TRUST_PROXY: '1' }); });
  after(() => s && s.stop());
  const alive = async () => (await request(s.port, { path: '/api/health' })).status === 200;

  test('F-01: malformed URLs return 400 and never crash the process', async () => {
    for (const p of ['//', '//%5c', '//a%25', '//%5c%5clocalhost%5cc$%5cwindows%5cwin.ini']) {
      const r = await request(s.port, { path: p });
      assert.equal(r.status, 400, `GET ${p}`);
    }
    assert.ok(await alive(), 'server still running');
    assert.equal(s.proc.exitCode, null);
  });

  test('security headers are present on pages and API responses', async () => {
    for (const p of ['/', '/api/health']) {
      const { headers: h } = await request(s.port, { path: p });
      assert.match(h['content-security-policy'], /default-src 'self'/);
      assert.match(h['content-security-policy'], /frame-ancestors 'none'/);
      assert.match(h['content-security-policy'], /object-src 'none'/);
      assert.equal(h['x-content-type-options'], 'nosniff');
      assert.equal(h['x-frame-options'], 'DENY');
      assert.match(h['strict-transport-security'], /max-age=\d+/);
      assert.equal(h['access-control-allow-origin'], undefined, 'no CORS grant');
    }
  });

  test('static files: traversal, dotfiles, odd paths and methods are refused', async () => {
    const cases = {
      '/..%2fserver.js': [403], '/..%5cserver.js': [403], '/..%5c..%5c.env': [403, 404], '/../../.env': [403, 404],
      '/%2e%2e/%2e%2e/.env': [403, 404], '/..%2fpublic-x/a.js': [403], '/../content.json': [403, 404],
      '/../data/messages.json': [403, 404], '/%E0%A4%A': [400], '/index.html%00.js': [400],
      '/index.html::%24DATA': [404], '/index.html.': [404], '/arch': [404], '/.env': [404],
    };
    for (const [p, ok] of Object.entries(cases)) {
      const r = await request(s.port, { path: p });
      assert.ok(ok.includes(r.status), `GET ${p} -> ${r.status}`);
      assert.doesNotMatch(r.text, /RESEND_API_KEY|require\('http'\)/, `GET ${p} leaked a file`);
    }
    assert.equal((await request(s.port, { method: 'POST', path: '/index.html' })).status, 405);
    assert.equal((await request(s.port, { path: '/' })).status, 200);
  });

  test('/api/content hides internal keys', async () => {
    const r = await request(s.port, { path: '/api/content' });
    assert.equal(r.status, 200);
    assert.ok(r.json.profile, 'content returned');
    assert.equal(Object.keys(r.json).some(k => k.startsWith('_')), false);
  });

  test('contact: cross-site content types are refused (CSRF)', async () => {
    assert.equal((await postContact(s.port, null, { type: 'text/plain', raw: JSON.stringify(VALID) })).status, 415);
    assert.equal((await postContact(s.port, null, { type: 'application/x-www-form-urlencoded', raw: 'name=x' })).status, 415);
  });

  test('contact: malformed and oversized bodies', async () => {
    assert.equal((await postContact(s.port, null, { raw: '[1,2]' })).status, 400);
    assert.equal((await postContact(s.port, null, { raw: '{not json' })).status, 400);
    assert.equal((await postContact(s.port, { name: { a: 1 }, email: ['x'], message: 5 })).status, 422);
    const big = await postContact(s.port, { message: 'a'.repeat(30000) });
    assert.equal(big.status, 413);
    assert.equal(big.json.error, 'Message too large.');
  });

  test('F-03: crafted email cannot stall the server (ReDoS)', async () => {
    for (const email of ['a@' + '.'.repeat(19000) + '@', 'a@' + 'a.'.repeat(9000) + '@', 'a@' + 'a'.repeat(19000)]) {
      const t = process.hrtime.bigint();
      const r = await postContact(s.port, { name: 'ab', email, message: '0123456789ab' });
      const ms = Number(process.hrtime.bigint() - t) / 1e6;
      assert.equal(r.status, 422);
      assert.ok(ms < 250, `took ${ms.toFixed(0)} ms`);
    }
  });

  test('F-03: email pattern still accepts real addresses and rejects bad ones', async () => {
    for (const email of ['grace@example.com', "o'brien@mail.co.uk", 'first.last+tag@sub.domain.io']) {
      const r = await postContact(s.port, { ...VALID, email });
      assert.equal(r.status, 201, email);
    }
    for (const email of ['a@b', 'a@b.c', 'a@b..com', 'a b@c.com', 'a@b.com.', '<x>@y.com', 'a@@b.com']) {
      const r = await postContact(s.port, { ...VALID, email });
      assert.equal(r.status, 422, email);
    }
  });

  test('contact: valid message is stored with control characters stripped', async () => {
    const r = await postContact(s.port, { ...VALID, name: 'Eve\r\nBcc: x@evil.test', company: 'A\u0000B' });
    assert.equal(r.status, 201);
    const m = readMessages(s.dataDir).find(x => x.id === r.json.id);
    assert.ok(m, 'message stored');
    assert.doesNotMatch(m.name + m.company, /[\r\n\u0000]/);
    assert.equal(m.emailed, false, 'email disabled in tests');
  });

  test('contact: honeypot submissions are accepted silently but not stored', async () => {
    const before = fs.existsSync(path.join(s.dataDir, 'messages.json')) ? readMessages(s.dataDir).length : 0;
    const r = await postContact(s.port, { ...VALID, website: 'http://spam.test' });
    assert.equal(r.status, 200);
    const now = fs.existsSync(path.join(s.dataDir, 'messages.json')) ? readMessages(s.dataDir).length : 0;
    assert.equal(now, before);
  });

  test('F-09: logs carry no visitor name or full email', async () => {
    await postContact(s.port, { ...VALID, name: 'Zelda Logcheck', email: 'zelda.logcheck@example.org' });
    await new Promise(r => setTimeout(r, 100));
    assert.doesNotMatch(s.log(), /Zelda Logcheck|zelda\.logcheck@/);
    assert.match(s.log(), /\*\*\*@example\.org/);
  });

  test('rate limit: 6th attempt from one client within 10 minutes gets 429', async () => {
    const ip = nextIp();
    const codes = [];
    for (let i = 0; i < 6; i++) codes.push((await postContact(s.port, { name: 'x' }, { ip })).status);
    assert.deepEqual(codes, [422, 422, 422, 422, 422, 429]);
  });

  test('F-08: one IPv6 /64 shares a single rate-limit bucket', async () => {
    const codes = [];
    for (let i = 1; i <= 6; i++) codes.push((await postContact(s.port, { name: 'x' }, { ip: `2001:db8:aa:bb::${i.toString(16)}` })).status);
    assert.equal(codes[5], 429);
    assert.equal((await postContact(s.port, { name: 'x' }, { ip: '2001:db8:aa:cc::1' })).status, 422, 'other /64 unaffected');
  });

  test('F-04: junk traffic from many IPs cannot lock real visitors out', async () => {
    for (let i = 0; i < 70; i++) await postContact(s.port, { name: 'x' }); // 70 invalid posts, each from a new IP
    const r = await postContact(s.port, VALID);
    assert.equal(r.status, 201);
  });

  test('F-07: https redirect refuses a hostile Host header', async () => {
    const bad = await request(s.port, { path: '/', headers: { Host: 'evil.example/@x', 'X-Forwarded-Proto': 'http' } });
    assert.equal(bad.status, 400);
    const ok = await request(s.port, { path: '/about', headers: { Host: 'mysite.dev', 'X-Forwarded-Proto': 'http' } });
    assert.equal(ok.status, 301);
    assert.equal(ok.headers.location, 'https://mysite.dev/about');
  });

  test('F-05: store recovers after a failed write (queue not poisoned)', async () => {
    const file = path.join(s.dataDir, 'messages.json');
    fs.rmSync(file, { force: true });
    fs.mkdirSync(file); // force the next write to fail
    const fail = await postContact(s.port, VALID);
    assert.equal(fail.status, 500, 'neither emailed nor stored');
    fs.rmdirSync(file);
    const ok = await postContact(s.port, VALID);
    assert.equal(ok.status, 201);
    assert.equal(readMessages(s.dataDir).length, 1);
  });

  test('F-06: a corrupt messages file is preserved, not overwritten', async () => {
    const file = path.join(s.dataDir, 'messages.json');
    const corrupt = '[{"id":"old-1"},{"id":"old-2"} TRUNCATED';
    fs.writeFileSync(file, corrupt);
    const r = await postContact(s.port, VALID);
    assert.equal(r.status, 201);
    const aside = fs.readdirSync(s.dataDir).filter(f => f.startsWith('messages.corrupt-'));
    assert.equal(aside.length, 1);
    assert.equal(fs.readFileSync(path.join(s.dataDir, aside[0]), 'utf8'), corrupt);
    assert.equal(readMessages(s.dataDir).length, 1);
    assert.equal(fs.readdirSync(s.dataDir).some(f => f.endsWith('.tmp')), false, 'no temp file left');
  });
});

describe('server security (no proxy, PUBLIC_HOST set)', () => {
  let s;
  before(async () => { s = await startServer({ TRUST_PROXY: '', PUBLIC_HOST: 'mysite.dev' }); });
  after(() => s && s.stop());

  test('X-Forwarded-For is ignored without TRUST_PROXY (no rate-limit bypass)', async () => {
    const codes = [];
    for (let i = 0; i < 6; i++) codes.push((await postContact(s.port, { name: 'x' }, { ip: `203.0.113.${i + 1}` })).status);
    assert.equal(codes[5], 429);
  });

  test('X-Forwarded-Proto is ignored without TRUST_PROXY', async () => {
    const r = await request(s.port, { path: '/', headers: { 'X-Forwarded-Proto': 'http' } });
    assert.equal(r.status, 200);
  });
});

describe('server security (proxy + PUBLIC_HOST)', () => {
  let s;
  before(async () => { s = await startServer({ TRUST_PROXY: '1', PUBLIC_HOST: 'mysite.dev' }); });
  after(() => s && s.stop());

  test('F-07: redirect always targets PUBLIC_HOST, whatever Host says', async () => {
    const r = await request(s.port, { path: '/x?y=1', headers: { Host: 'evil.example', 'X-Forwarded-Proto': 'http' } });
    assert.equal(r.status, 301);
    assert.equal(r.headers.location, 'https://mysite.dev/x?y=1');
  });
});

describe('hardening round 3', () => {
  let s;
  before(async () => { s = await startServer({ TRUST_PROXY: '1' }); });
  after(() => s && s.stop());

  test('F-07: redirects are never cacheable', async () => {
    const r = await request(s.port, { path: '/', headers: { Host: 'mysite.dev', 'X-Forwarded-Proto': 'http' } });
    assert.equal(r.status, 301);
    assert.equal(r.headers['cache-control'], 'no-store');
  });

  test('F-12: stylesheets and <style> blocks limited to own origin; only style attributes inline', async () => {
    const csp = (await request(s.port, { path: '/' })).headers['content-security-policy'];
    assert.match(csp, /style-src-elem 'self'(;|$)/);
    assert.match(csp, /style-src-attr 'unsafe-inline'/);
    assert.doesNotMatch(csp, /style-src-elem[^;]*unsafe-inline/);
  });

  test('F-13: HSTS does not force https on other subdomains', async () => {
    const h = (await request(s.port, { path: '/' })).headers['strict-transport-security'];
    assert.equal(h, 'max-age=31536000');
  });

  test('F-16: no third-party font or style origins; fonts served locally', async () => {
    const page = await request(s.port, { path: '/' });
    assert.doesNotMatch(page.text + page.headers['content-security-policy'], /googleapis|gstatic/);
    const css = await request(s.port, { path: '/fonts.css' });
    assert.equal(css.status, 200);
    const urls = [...new Set(css.text.match(/\/fonts\/[\w.-]+\.woff2/g))];
    assert.equal(urls.length, 23);
    for (const u of urls) {
      const f = await request(s.port, { path: u });
      assert.equal(f.status, 200, u);
      assert.equal(f.headers['content-type'], 'font/woff2', u);
    }
  });

  test('F-15: stored copies older than the retention period are pruned; undated ones kept', async () => {
    const old = { id: 'old', receivedAt: new Date(Date.now() - 400 * 864e5).toISOString() };
    const recent = { id: 'recent', receivedAt: new Date(Date.now() - 30 * 864e5).toISOString() };
    const undated = { id: 'undated' };
    fs.writeFileSync(path.join(s.dataDir, 'messages.json'), JSON.stringify([old, recent, undated]));
    const r = await postContact(s.port, VALID);
    assert.equal(r.status, 201);
    assert.deepEqual(readMessages(s.dataDir).map(m => m.id), ['recent', 'undated', r.json.id]);
  });
});

describe('retention disabled and local binding', () => {
  let s;
  before(async () => { s = await startServer({ MESSAGE_RETENTION_DAYS: '0', HOST: '127.0.0.1' }); });
  after(() => s && s.stop());

  test('F-15: MESSAGE_RETENTION_DAYS=0 keeps everything', async () => {
    const old = { id: 'old', receivedAt: '2001-01-01T00:00:00.000Z' };
    fs.writeFileSync(path.join(s.dataDir, 'messages.json'), JSON.stringify([old]));
    assert.equal((await postContact(s.port, VALID)).status, 201);
    assert.equal(readMessages(s.dataDir)[0].id, 'old');
  });

  test('F-14: HOST limits the listening interface', async () => {
    assert.match(s.log(), /listening on 127\.0\.0\.1 only/);
    assert.equal((await request(s.port, { path: '/api/health' })).status, 200);
  });
});
