// GET /api/content -> portfolio content from content.json, without internal "_" keys.
const fs = require('fs');
const path = require('path');
const { send } = require('./_http');

const CONTENT = path.join(__dirname, '..', 'content.json');

module.exports = async (req, res) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, { ok: false, error: 'Method not allowed' }, { Allow: 'GET, HEAD' });
  try {
    const content = JSON.parse(await fs.promises.readFile(CONTENT, 'utf8'));
    for (const k of Object.keys(content)) if (k.startsWith('_')) delete content[k]; // internal notes stay private
    return send(res, 200, content);
  } catch (e) {
    console.error('content error', e.message);
    return send(res, 500, { ok: false, error: 'Content unavailable' });
  }
};
