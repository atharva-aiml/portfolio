// Contact-form logic shared by the local server (server.js) and the Vercel functions (api/).
// Zero dependencies.

// Linear-time pattern: domain labels exclude ".", so the engine never has overlapping choices to backtrack through.
// The length cap is checked first, so the regex only ever sees <= 200 characters.
const EMAIL_RE = /^[^\s@<>",;:()\\[\]]+@(?:[^\s@<>",;:()\\[\].]+\.)+[^\s@<>",;:()\\[\].]{2,}$/;
// strip control characters (incl. CR/LF, so nothing can break out of the email subject line)
const oneLine = v => (typeof v === 'string' ? v : '').replace(/[\x00-\x1f\x7f\p{Zl}\p{Zp}]+/gu, ' ').trim();
const multiLine = v => (typeof v === 'string' ? v : '').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b-\u001f\u007f]+/g, '').trim();
function validate(b) {
  const errors = {};
  const name = oneLine(b.name), email = oneLine(b.email), message = multiLine(b.message);
  if (name.length < 2 || name.length > 100) errors.name = 'Please enter your name (2–100 characters).';
  if (email.length > 200 || !EMAIL_RE.test(email)) errors.email = 'Please enter a valid email address.';
  if (message.length < 10 || message.length > 5000) errors.message = 'Message should be 10–5000 characters.';
  return { errors, clean: { name, email, message, company: oneLine(b.company).slice(0, 120) } };
}

// logs keep a message id and the sender's email domain only, not their name or full address
const maskEmail = e => { const at = String(e).lastIndexOf('@'); return at > 0 ? `***${String(e).slice(at)}` : '***'; };

const escHtml = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Email settings come from the environment: RESEND_API_KEY, CONTACT_TO, optional CONTACT_FROM.
// onboarding@resend.dev works without a verified domain, but only delivers to the Resend account's own email.
const emailConfig = (env = process.env) => ({
  apiKey: env.RESEND_API_KEY || '',
  to: env.CONTACT_TO || '',
  from: env.CONTACT_FROM || 'Portfolio Contact <onboarding@resend.dev>',
});

// Returns { ok: true, id } or { ok: false, error }. Never throws.
async function sendEmail(msg, { apiKey, to, from }, timeoutMs = 10000) {
  if (!apiKey || !to) return { ok: false, error: `${!apiKey ? 'RESEND_API_KEY' : 'CONTACT_TO'} not configured` };
  const when = new Date(msg.receivedAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' });
  const text = `New message from your portfolio\n\nName: ${msg.name}\nEmail: ${msg.email}\nCompany: ${msg.company || '—'}\nReceived: ${when} IST\n\n${msg.message}\n\n— Reply to this email to answer ${msg.name} directly.`;
  const html = `<div style="font-family:Inter,Arial,sans-serif;max-width:560px;color:#141414">
    <p style="font:12px monospace;color:#e8452c;letter-spacing:.08em;text-transform:uppercase;margin:0 0 8px">New portfolio message</p>
    <h2 style="font-family:Georgia,serif;font-weight:400;font-size:26px;margin:0 0 16px">${escHtml(msg.name)}</h2>
    <table style="font-size:14px;border-collapse:collapse;margin-bottom:16px">
      <tr><td style="color:#6b675e;padding:2px 16px 2px 0">Email</td><td><a href="mailto:${escHtml(msg.email)}">${escHtml(msg.email)}</a></td></tr>
      <tr><td style="color:#6b675e;padding:2px 16px 2px 0">Company</td><td>${escHtml(msg.company || '—')}</td></tr>
      <tr><td style="color:#6b675e;padding:2px 16px 2px 0">Received</td><td>${escHtml(when)} IST</td></tr>
    </table>
    <div style="white-space:pre-wrap;font-size:15px;line-height:1.6;background:#f4f1ea;border-left:3px solid #e8452c;padding:14px 16px">${escHtml(msg.message)}</div>
    <p style="font-size:12px;color:#6b675e;margin-top:16px">Reply to this email to answer ${escHtml(msg.name)} directly.</p>
  </div>`;
  try {
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from, to: [to], reply_to: msg.email, subject: `Portfolio: message from ${msg.name}${msg.company ? ` (${msg.company})` : ''}`, text, html }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    const out = await r.json().catch(() => ({}));
    if (!r.ok) return { ok: false, error: `Resend ${r.status}: ${out.message || out.name || 'request failed'}` };
    return { ok: true, id: out.id };
  } catch (e) { return { ok: false, error: e.name === 'TimeoutError' ? 'Resend request timed out' : e.message }; }
}

// One person usually controls a whole IPv6 /64, so rate-limit IPv6 by its first 4 groups.
const rateKey = ip => {
  ip = String(ip).replace(/^::ffff:(?=\d+\.\d+\.\d+\.\d+$)/i, ''); // IPv4-mapped IPv6 -> plain IPv4
  if (!ip.includes(':')) return ip;
  const [head, tail = ''] = ip.split('%')[0].toLowerCase().split('::');
  const h = head ? head.split(':') : [], t = tail ? tail.split(':') : [];
  const full = ip.includes('::') ? [...h, ...Array(Math.max(0, 8 - h.length - t.length)).fill('0'), ...t] : h;
  return full.slice(0, 4).map(g => g.replace(/^0+(?=.)/, '')).join(':') + '::/64';
};

// Contact-form rate limits, kept in memory:
//  - per client: 5 attempts / 10 min (every attempt counts, valid or not)
//  - site-wide: 60 ACCEPTED messages / hour, which caps email quota use.
//    Only messages that pass validation count, so junk traffic can't lock real visitors out.
// On Vercel each function instance keeps its own counts, so there the limits are best effort.
function createLimiter({ win = 10 * 60 * 1000, max = 5, globalWin = 60 * 60 * 1000, globalMax = 60 } = {}) {
  const hits = new Map();
  let accepted = [];
  const prune = now => { for (const [k, arr] of hits) if (arr.every(t => now - t >= win)) hits.delete(k); };
  return {
    limited(key) {
      const now = Date.now();
      if (hits.size > 10000) prune(now); // the map can't grow without bound, even without a timer
      const arr = (hits.get(key) || []).filter(t => now - t < win);
      arr.push(now); hits.set(key, arr);
      return arr.length > max;
    },
    globalFull() { const now = Date.now(); accepted = accepted.filter(t => now - t < globalWin); return accepted.length >= globalMax; },
    accept() { accepted.push(Date.now()); },
    prune() { prune(Date.now()); },
  };
}

module.exports = { EMAIL_RE, oneLine, multiLine, validate, maskEmail, escHtml, emailConfig, sendEmail, rateKey, createLimiter };
