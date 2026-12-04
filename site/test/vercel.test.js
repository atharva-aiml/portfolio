// Tests for the Vercel deployment: vercel.json and the functions in api/.
// Run with `node --test site/test/`. Email is disabled or faked; nothing is ever sent.
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const http = require('node:http');
const net = require('node:net');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SITE = path.join(__dirname, '..');
process.env.RESEND_API_KEY = ''; process.env.CONTACT_TO = ''; // the functions read these per request

const freePort = () => new Promise((resolve, reject) => {
  const s = net.createServer().once('error', reject).listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); });
});

// Serve one function on a plain Node server (no Vercel helpers, so req.body is undefined).
async function serve(fn) {
  const s = http.createServer((req, res) => Promise.resolve(fn(req, res)).catch(e => { res.statusCode = 599; res.end(String(e)); }));
  await new Promise(r => s.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${s.address().port}`;
  return { base, close: () => new Promise(r => s.close(r)) };
}
const post = (base, body, { type = 'application/json', ip = '203.0.113.1' } = {}) =>
  fetch(base, { method: 'POST', headers: { 'Content-Type': type, 'X-Real-IP': ip }, body: typeof body === 'string' ? body : JSON.stringify(body) });
const good = { name: 'Ada Lovelace', email: 'ada@example.com', message: 'Hello, I would like to talk about a role.' };

describe('vercel.json', () => {
  const cfg = JSON.parse(fs.readFileSync(path.join(SITE, 'vercel.json'), 'utf8'));
  const all = Object.fromEntries(cfg.headers.find(h => h.source === '/(.*)').headers.map(h => [h.key.toLowerCase(), h.value]));

  test('security headers match what the local server sends (incl. frame-src from content.json)', async () => {
    const port = await freePort();
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'portfolio-test-'));
    const proc = spawn(process.execPath, ['server.js'], { cwd: SITE, stdio: 'ignore',
      env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', RESEND_API_KEY: '', CONTACT_TO: '', DATA_DIR: dataDir, TRUST_PROXY: '' } });
    try {
      let r;
      for (let i = 0; i < 50 && !r; i++) { r = await fetch(`http://127.0.0.1:${port}/`).catch(() => null); if (!r) await new Promise(x => setTimeout(x, 100)); }
      assert.ok(r, 'local server did not start');
      for (const k of ['content-security-policy', 'strict-transport-security', 'x-content-type-options', 'x-frame-options',
        'referrer-policy', 'permissions-policy', 'cross-origin-opener-policy', 'cross-origin-resource-policy'])
        assert.equal(all[k], r.headers.get(k), `${k} differs: update vercel.json to match server.js / content.json`);
    } finally { proc.kill(); fs.rmSync(dataDir, { recursive: true, force: true }); }
  });

  test('content.json is bundled with the content function; secrets and messages are not uploaded', () => {
    assert.equal(cfg.functions['api/content.js'].includeFiles, 'content.json');
    assert.equal(cfg.outputDirectory, 'public');
    const ignore = fs.readFileSync(path.join(SITE, '.vercelignore'), 'utf8').split(/\r?\n/);
    for (const p of ['.env', '.env.*', 'data/']) assert.ok(ignore.includes(p), `.vercelignore must list ${p}`);
  });

  test('nothing private sits in public/ (it is served as-is)', () => {
    const walk = d => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(path.join(d, e.name)) : [e.name]);
    const names = walk(path.join(SITE, 'public'));
    assert.ok(!names.some(n => n.startsWith('.') || n === 'messages.json' || n === 'content.json'));
  });
});

describe('api/content', () => {
  let srv; before(async () => { srv = await serve(require('../api/content')); }); after(() => srv.close());

  test('returns content without internal "_" keys', async () => {
    const r = await fetch(srv.base); assert.equal(r.status, 200);
    assert.equal(r.headers.get('cache-control'), 'no-store');
    const body = await r.json();
    assert.ok(Array.isArray(body.projects));
    assert.ok(!Object.keys(body).some(k => k.startsWith('_')));
  });
  test('refuses other methods', async () => {
    assert.equal((await fetch(srv.base, { method: 'POST' })).status, 405);
  });
});

describe('api/contact', () => {
  let srv; before(async () => { srv = await serve(require('../api/contact')); }); after(() => srv.close());

  test('refuses GET, non-JSON, malformed and oversized bodies', async () => {
    assert.equal((await fetch(srv.base)).status, 405);
    assert.equal((await post(srv.base, 'name=x', { type: 'application/x-www-form-urlencoded', ip: '10.0.0.1' })).status, 415);
    assert.equal((await post(srv.base, '{bad', { ip: '10.0.0.2' })).status, 400);
    assert.equal((await post(srv.base, '[]', { ip: '10.0.0.3' })).status, 400);
    assert.equal((await post(srv.base, { ...good, message: 'x'.repeat(30000) }, { ip: '10.0.0.4' })).status, 413);
  });
  test('field errors come back as 422 with per-field messages', async () => {
    const r = await post(srv.base, { name: 'A', email: 'nope', message: 'short' }, { ip: '10.0.1.1' });
    assert.equal(r.status, 422);
    assert.deepEqual(Object.keys((await r.json()).fields).sort(), ['email', 'message', 'name']);
  });
  test('honeypot is accepted silently', async () => {
    const r = await post(srv.base, { ...good, website: 'spam' }, { ip: '10.0.2.1' });
    assert.equal(r.status, 200);
  });
  test('without email settings the visitor gets an error (nothing would be kept)', async () => {
    const r = await post(srv.base, good, { ip: '10.0.3.1' });
    assert.equal(r.status, 500);
  });
  test('a valid message is emailed through Resend with control characters stripped', async () => {
    const realFetch = global.fetch; let sent;
    process.env.RESEND_API_KEY = 're_test'; process.env.CONTACT_TO = 'me@example.com';
    global.fetch = async (url, opts) => {
      if (String(url).startsWith('https://api.resend.com/')) { sent = JSON.parse(opts.body); return new Response(JSON.stringify({ id: 'em_1' }), { status: 200 }); }
      return realFetch(url, opts);
    };
    try {
      const r = await realFetch(srv.base, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Real-IP': '10.0.4.1' },
        body: JSON.stringify({ ...good, name: 'Ada\r\nBcc: x@evil.test' }) });
      assert.equal(r.status, 201);
      assert.deepEqual(sent.to, ['me@example.com']);
      assert.ok(!/[\r\n]/.test(sent.subject));
      assert.equal(sent.reply_to, 'ada@example.com');
    } finally { global.fetch = realFetch; process.env.RESEND_API_KEY = ''; process.env.CONTACT_TO = ''; }
  });
  test('rate limit: 6th attempt from one client within 10 minutes gets 429', async () => {
    const codes = [];
    for (let i = 0; i < 6; i++) codes.push((await post(srv.base, { name: 'A' }, { ip: '198.51.100.7' })).status);
    assert.deepEqual(codes, [422, 422, 422, 422, 422, 429]);
  });
  test('body already parsed by the Vercel runtime (req.body) is handled', async () => {
    const fn = require('../api/contact');
    const res = { statusCode: 0, headers: {}, setHeader(k, v) { this.headers[k] = v; }, end(b) { this.body = b; } };
    await fn({ method: 'POST', headers: { 'content-type': 'application/json', 'x-real-ip': '10.0.5.1' }, body: { name: 'A', email: 'x', message: 'y' } }, res);
    assert.equal(res.statusCode, 422);
    const bad = { method: 'POST', headers: { 'content-type': 'application/json', 'x-real-ip': '10.0.5.2' } };
    Object.defineProperty(bad, 'body', { get() { throw new Error('Invalid JSON'); } });
    await fn(bad, res);
    assert.equal(res.statusCode, 400);
  });
});
