// Zero-dependency backend for the portfolio.
//   GET  /api/content  -> portfolio content (content.json, edited in one place)
//   POST /api/contact  -> validates + stores a recruiter message in data/messages.json
//   GET  /api/health   -> liveness
// Everything else is served from ./public.
const http = require('http');
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const crypto = require('crypto');
const { validate, maskEmail, emailConfig, sendEmail, rateKey, createLimiter } = require('./lib/contact');

const ROOT = __dirname;

// Minimal .env loader (no dependencies): site/.env, then the project root's .env.
// Real environment variables always win; the first file to define a key wins.
for (const file of [path.join(ROOT, '.env'), path.join(ROOT, '..', '.env')]) {
  let raw; try { raw = fs.readFileSync(file, 'utf8'); } catch { continue; }
  for (const line of raw.split(/\r?\n/)) {
    if (line.trim().startsWith('#')) continue;
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/i); if (!m) continue;
    if (process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2');
  }
}

const PORT = +process.env.PORT || 5173;
// Email delivery via Resend (https://resend.com). Without a key, messages are only stored on disk.
const EMAIL = emailConfig();
const { apiKey: RESEND_API_KEY, to: CONTACT_TO, from: CONTACT_FROM } = EMAIL;
const PUBLIC = path.join(ROOT, 'public');
const CONTENT = path.join(ROOT, 'content.json');
const DATA_DIR = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(ROOT, 'data'); // override used by tests
const MESSAGES = path.join(DATA_DIR, 'messages.json');
const RETENTION_DAYS = (() => { // unset, empty or invalid -> 365; "0" -> keep forever
  const n = Number.parseInt(String(process.env.MESSAGE_RETENTION_DAYS ?? '').trim(), 10);
  return Number.isNaN(n) ? 365 : Math.max(0, n);
})();
// Network interface: hosts set PORT and need all interfaces; plain local runs (no PORT) stay on this computer only.
// HOST overrides either way (e.g. HOST=0.0.0.0 to test from your phone on the same Wi-Fi).
// Local default = both loopback addresses, so "localhost" works whether a client resolves it to IPv4 or IPv6.
const BIND_HOSTS = process.env.HOST ? [process.env.HOST] : process.env.PORT ? [] : ['127.0.0.1', '::1'];

const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp',
  '.pdf': 'application/pdf', '.ico': 'image/x-icon', '.woff2': 'font/woff2' };

// Set TRUST_PROXY=1 only when the app runs behind a reverse proxy / host (Render, Railway, Fly, nginx…)
// that sets X-Forwarded-For / X-Forwarded-Proto. Without a proxy these headers are attacker-controlled.
const TRUST_PROXY = /^(1|true|yes)$/i.test(process.env.TRUST_PROXY || '');
// Canonical public host (e.g. "atharva.dev"). When set, https redirects always go there instead of trusting the Host header.
const PUBLIC_HOST = (process.env.PUBLIC_HOST || '').trim().toLowerCase();
const HOST_RE = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)*(:\d{1,5})?$/i;

// The live-project iframe is the only third-party frame; allow exactly the origins listed in content.json.
let frameCache = { mtime: 0, origins: '' };
function frameOrigins() {
  try {
    const { mtimeMs } = fs.statSync(CONTENT);
    if (mtimeMs !== frameCache.mtime) {
      const c = JSON.parse(fs.readFileSync(CONTENT, 'utf8'));
      const set = new Set();
      for (const p of c.projects || []) { try { const u = new URL(p.liveUrl); if (u.protocol === 'https:') set.add(u.origin); } catch { /* no live url */ } }
      frameCache = { mtime: mtimeMs, origins: [...set].join(' ') };
    }
  } catch { /* keep last known value */ }
  return frameCache.origins || "'none'";
}

const securityHeaders = () => ({
  'Content-Security-Policy': [
    "default-src 'self'",
    "script-src 'self' https://cdnjs.cloudflare.com",
    // Stylesheets and <style> blocks: own files only. Inline style="" ATTRIBUTES stay allowed because GSAP
    // (ScrollTrigger, Flip) writes them with setAttribute. The plain style-src line is the fallback for old browsers.
    "style-src 'self' 'unsafe-inline'",
    "style-src-elem 'self'",
    "style-src-attr 'unsafe-inline'",
    "font-src 'self'", // fonts are self-hosted in public/fonts
    "img-src 'self' data:",
    "connect-src 'self'",
    `frame-src ${frameOrigins()}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; '),
  // ignored by browsers over plain http (localhost). No includeSubDomains: other subdomains of your domain may not serve https.
  'Strict-Transport-Security': 'max-age=31536000',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), geolocation=(), payment=(), usb=(), interest-cohort=()',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Resource-Policy': 'same-origin',
});

const send = (res, status, body, headers = {}) => {
  const isObj = typeof body === 'object' && !Buffer.isBuffer(body);
  res.writeHead(status, { ...securityHeaders(), 'Content-Type': isObj ? 'application/json' : 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', ...headers });
  res.end(isObj ? JSON.stringify(body) : body);
};

const clientIp = req => {
  if (TRUST_PROXY) { // the right-most entry is the one your own proxy appended; earlier ones can be forged
    const xff = String(req.headers['x-forwarded-for'] || '').split(',').map(s => s.trim()).filter(Boolean);
    if (xff.length) return xff[xff.length - 1];
  }
  return req.socket.remoteAddress || 'unknown';
};

const limiter = createLimiter();
// drop expired entries so the map can't grow without bound
setInterval(() => limiter.prune(), 60 * 1000).unref();

const readBody = req => new Promise((resolve, reject) => {
  let size = 0, tooBig = false; const chunks = [];
  // over the limit: stop buffering and answer 413 (the connection is closed after the reply)
  req.on('data', c => { if (tooBig) return; size += c.length; if (size > 20_000) { tooBig = true; reject(Object.assign(new Error('Payload too large'), { status: 413 })); } else chunks.push(c); });
  req.on('end', () => { if (!tooBig) resolve(Buffer.concat(chunks).toString('utf8')); });
  req.on('error', reject);
});

let writeQueue = Promise.resolve(); // serialise writes so concurrent posts never clobber the file
function storeMessage(msg) {
  // .catch first: one failed write must not reject every later write in the chain
  const task = writeQueue.catch(() => {}).then(async () => {
    await fsp.mkdir(DATA_DIR, { recursive: true });
    let list = [];
    let raw = null;
    try { raw = await fsp.readFile(MESSAGES, 'utf8'); } catch (e) { if (e.code !== 'ENOENT') throw e; }
    if (raw !== null) {
      try { list = JSON.parse(raw); if (!Array.isArray(list)) throw new Error('not an array'); }
      catch {
        // never overwrite messages we can't parse: set the damaged file aside and start a new one
        const aside = path.join(DATA_DIR, `messages.corrupt-${Date.now()}.json`);
        await fsp.rename(MESSAGES, aside);
        console.error(`[store] messages.json was unreadable; preserved it as ${path.basename(aside)}`);
        list = [];
      }
    }
    list.push(msg);
    // retention: drop stored copies older than MESSAGE_RETENTION_DAYS (default 365; 0 keeps everything).
    // Entries without a valid date are kept. The emailed copy in your inbox is not affected.
    if (RETENTION_DAYS > 0) {
      const cutoff = Date.now() - RETENTION_DAYS * 864e5;
      list = list.filter(m => { const t = Date.parse(m && m.receivedAt); return Number.isNaN(t) || t >= cutoff; });
    }
    // atomic replace: write a temp file, then rename over the original, so a crash can't leave half a file
    const tmp = `${MESSAGES}.${process.pid}.tmp`;
    await fsp.writeFile(tmp, JSON.stringify(list, null, 2));
    try { await fsp.rename(tmp, MESSAGES); }
    catch (e) { // Windows can refuse the rename while another program holds the file open
      if (e.code !== 'EPERM' && e.code !== 'EACCES' && e.code !== 'EBUSY') throw e;
      await fsp.writeFile(MESSAGES, JSON.stringify(list, null, 2));
      await fsp.rm(tmp, { force: true });
    }
  });
  writeQueue = task;
  return task;
}

async function handleApi(req, res, url) {
  if (url.pathname === '/api/health' && req.method === 'GET') return send(res, 200, { ok: true });

  if (url.pathname === '/api/content' && req.method === 'GET') {
    try {
      const content = JSON.parse(await fsp.readFile(CONTENT, 'utf8'));
      for (const k of Object.keys(content)) if (k.startsWith('_')) delete content[k]; // internal notes stay private
      return send(res, 200, content);
    }
    catch (e) { console.error('content error', e.message); return send(res, 500, { ok: false, error: 'Content unavailable' }); }
  }

  if (url.pathname === '/api/contact' && req.method === 'POST') {
    // Requiring JSON forces a CORS preflight for cross-site requests, which this server never approves,
    // so other websites can't make visitors' browsers submit the form.
    if (!/^application\/json\b/i.test(req.headers['content-type'] || '')) return send(res, 415, { ok: false, error: 'Invalid request.' });
    if (limiter.limited(rateKey(clientIp(req)))) return send(res, 429, { ok: false, error: 'Too many messages. Please try again in a few minutes.' });
    let body;
    try { body = JSON.parse(await readBody(req) || '{}'); }
    catch (e) { return send(res, e.status || 400, { ok: false, error: e.status === 413 ? 'Message too large.' : 'Invalid request.' }, e.status === 413 ? { Connection: 'close' } : {}); }
    if (!body || typeof body !== 'object' || Array.isArray(body)) return send(res, 400, { ok: false, error: 'Invalid request.' });
    if (body.website) return send(res, 200, { ok: true, id: 'ok' }); // honeypot: silently accept bots
    const { errors, clean } = validate(body);
    if (Object.keys(errors).length) return send(res, 422, { ok: false, error: 'Please fix the highlighted fields.', fields: errors });
    if (limiter.globalFull()) return send(res, 429, { ok: false, error: 'The contact form is busy right now. Please try again later.' });
    limiter.accept();
    const msg = { id: crypto.randomUUID(), receivedAt: new Date().toISOString(), ...clean, ua: String(req.headers['user-agent'] || '').slice(0, 200) };
    // email first, then keep an on-disk copy as a backup (and a record of delivery status)
    const mail = await sendEmail(msg, EMAIL);
    msg.emailed = mail.ok; if (mail.ok) msg.emailId = mail.id; else msg.emailError = mail.error;
    let stored = true;
    try { await storeMessage(msg); } catch (e) { stored = false; console.error('store error', e.message); }
    console.log(`[contact] ${msg.receivedAt} ${msg.id} from ${maskEmail(msg.email)} · email ${mail.ok ? 'sent ' + mail.id : 'NOT sent (' + mail.error + ')'} · ${stored ? 'stored' : 'NOT stored'}`);
    // the visitor only sees an error if the message was neither emailed nor saved
    if (!mail.ok && !stored) return send(res, 500, { ok: false, error: 'Could not send your message. Please email me directly.' });
    return send(res, 201, { ok: true, id: msg.id });
  }

  return send(res, 404, { ok: false, error: 'Not found' });
}

async function serveStatic(req, res, url) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'Method not allowed', { Allow: 'GET, HEAD' });
  let p;
  try { p = decodeURIComponent(url.pathname); } catch { return send(res, 400, 'Bad request'); }
  if (p.includes('\0')) return send(res, 400, 'Bad request');
  if (p.endsWith('/')) p += 'index.html';
  const file = path.normalize(path.join(PUBLIC, p));
  // must stay inside public/ (the separator stops "public-other/" from matching) and never serve dotfiles
  if (!file.startsWith(PUBLIC + path.sep)) return send(res, 403, 'Forbidden');
  if (path.relative(PUBLIC, file).split(path.sep).some(seg => seg.startsWith('.'))) return send(res, 404, 'Not found');
  const type = TYPES[path.extname(file).toLowerCase()];
  if (!type) return send(res, 404, 'Not found'); // only known asset types are served
  try {
    const st = await fsp.stat(file);
    if (!st.isFile()) return send(res, 404, 'Not found');
    const data = await fsp.readFile(file);
    res.writeHead(200, { ...securityHeaders(), 'Content-Type': type, 'Content-Length': data.length });
    res.end(req.method === 'HEAD' ? undefined : data);
  } catch { send(res, 404, 'Not found'); }
}

const handleRequest = async (req, res) => {
  // Behind a TLS-terminating proxy, send plain-http visitors to https.
  // Only redirect to a configured PUBLIC_HOST, or to a syntactically valid hostname; anything else is refused.
  if (TRUST_PROXY && String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim() === 'http') {
    const host = PUBLIC_HOST || String(req.headers.host || '').toLowerCase();
    if (!HOST_RE.test(host) || !String(req.url).startsWith('/')) return send(res, 400, 'Bad request');
    // no-store: a shared cache must never keep a redirect whose target came from a request header
    res.writeHead(301, { Location: `https://${host}${req.url}`, 'Cache-Control': 'no-store' }); return res.end();
  }
  try {
    // parse inside the try: a path like "//" or "//%5c" is an invalid URL and used to throw uncaught, killing the process
    let url;
    try { url = new URL(req.url, 'http://localhost'); } catch { return send(res, 400, 'Bad request'); }
    if (url.pathname.startsWith('/api/')) await handleApi(req, res, url);
    else await serveStatic(req, res, url);
  } catch (e) { console.error(e); if (!res.headersSent) send(res, 500, { ok: false, error: 'Server error' }); }
};

const createServer = () => {
  const s = http.createServer(handleRequest);
  // drop slow / stalled connections (slowloris-style) instead of holding them open for minutes
  s.headersTimeout = 10_000;
  s.requestTimeout = 20_000;
  return s;
};
const onListening = bound => {
  console.log(`Portfolio running → http://localhost:${PORT}${bound.length ? ` (listening on ${bound.join(' and ')} only)` : ''}`);
  console.log(RESEND_API_KEY && CONTACT_TO ? `Contact form: emailing messages via Resend (from ${CONTACT_FROM})`
    : `Contact form: ${!RESEND_API_KEY ? 'RESEND_API_KEY' : 'CONTACT_TO'} not set, so messages are only saved to data/messages.json`);
};
if (!BIND_HOSTS.length) createServer().listen(PORT, () => onListening([]));
else {
  // one server per address; an address the machine lacks (e.g. IPv6 disabled) is skipped, any other error is fatal
  Promise.all(BIND_HOSTS.map(host => new Promise((resolve, reject) => {
    const s = createServer();
    s.once('error', e => (e.code === 'EADDRNOTAVAIL' || e.code === 'EAFNOSUPPORT') && BIND_HOSTS.length > 1 ? resolve(null) : reject(e));
    s.listen(PORT, host, () => resolve(host));
  }))).then(bound => {
    bound = bound.filter(Boolean);
    if (!bound.length) throw new Error(`could not listen on ${BIND_HOSTS.join(', ')}`);
    onListening(bound);
  }).catch(e => { console.error(e.message); process.exit(1); });
}
