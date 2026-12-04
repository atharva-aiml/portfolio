// Small helpers for the Vercel functions. Files starting with "_" are not deployed as routes.
// Security headers (CSP, HSTS…) are added to every response by vercel.json.

const send = (res, status, body, headers = {}) => {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Cache-Control', 'no-store');
  for (const [k, v] of Object.entries(headers)) res.setHeader(k, v);
  res.end(JSON.stringify(body));
};

const LIMIT = 20_000;

// Vercel's Node runtime may already have buffered and parsed the body (req.body); a plain Node
// server (used by the tests) has not. Handle both. Throws an error with .status 400 or 413.
async function readJson(req) {
  const fail = status => Object.assign(new Error('bad body'), { status });
  if (+req.headers['content-length'] > LIMIT) throw fail(413);
  let body;
  try { body = req.body; } catch { throw fail(400); } // the runtime's parser throws on invalid JSON
  if (body === undefined) {
    const chunks = []; let size = 0;
    for await (const c of req) { size += c.length; if (size > LIMIT) throw fail(413); chunks.push(c); }
    body = Buffer.concat(chunks).toString('utf8');
  }
  if (Buffer.isBuffer(body)) body = body.toString('utf8');
  if (typeof body === 'string') {
    if (body.length > LIMIT) throw fail(413);
    try { body = JSON.parse(body || '{}'); } catch { throw fail(400); }
  } else if (body && JSON.stringify(body).length > LIMIT) throw fail(413);
  return body;
}

// Vercel sets x-real-ip itself and overwrites x-forwarded-for, so visitors cannot forge them there.
const clientIp = req => String(req.headers['x-real-ip'] || String(req.headers['x-forwarded-for'] || '').split(',')[0]).trim()
  || (req.socket && req.socket.remoteAddress) || 'unknown';

module.exports = { send, readJson, clientIp };
