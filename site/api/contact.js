// POST /api/contact -> validates a recruiter message and emails it to you through Resend.
// Vercel functions cannot keep files, so unlike the local server there is no on-disk copy:
// the email in your inbox is the record. Needs RESEND_API_KEY and CONTACT_TO in Vercel's settings.
const crypto = require('crypto');
const { validate, maskEmail, emailConfig, sendEmail, rateKey, createLimiter } = require('../lib/contact');
const { send, readJson, clientIp } = require('./_http');

const limiter = createLimiter(); // per function instance, so best effort on Vercel

module.exports = async (req, res) => {
  if (req.method !== 'POST') return send(res, 405, { ok: false, error: 'Method not allowed' }, { Allow: 'POST' });
  // Requiring JSON forces a CORS preflight for cross-site requests, which is never approved,
  // so other websites can't make visitors' browsers submit the form.
  if (!/^application\/json\b/i.test(req.headers['content-type'] || '')) return send(res, 415, { ok: false, error: 'Invalid request.' });
  if (limiter.limited(rateKey(clientIp(req)))) return send(res, 429, { ok: false, error: 'Too many messages. Please try again in a few minutes.' });
  let body;
  try { body = await readJson(req); }
  catch (e) { return send(res, e.status || 400, { ok: false, error: e.status === 413 ? 'Message too large.' : 'Invalid request.' }); }
  if (!body || typeof body !== 'object' || Array.isArray(body)) return send(res, 400, { ok: false, error: 'Invalid request.' });
  if (body.website) return send(res, 200, { ok: true, id: 'ok' }); // honeypot: silently accept bots
  const { errors, clean } = validate(body);
  if (Object.keys(errors).length) return send(res, 422, { ok: false, error: 'Please fix the highlighted fields.', fields: errors });
  if (limiter.globalFull()) return send(res, 429, { ok: false, error: 'The contact form is busy right now. Please try again later.' });
  limiter.accept();
  const msg = { id: crypto.randomUUID(), receivedAt: new Date().toISOString(), ...clean };
  // 8 s leaves room inside the browser's 10 s wait, cold start included
  const mail = await sendEmail(msg, emailConfig(), 8000);
  console.log(`[contact] ${msg.receivedAt} ${msg.id} from ${maskEmail(msg.email)} · email ${mail.ok ? 'sent ' + mail.id : 'NOT sent (' + mail.error + ')'}`);
  if (!mail.ok) return send(res, 500, { ok: false, error: 'Could not send your message.' });
  return send(res, 201, { ok: true, id: msg.id });
};
