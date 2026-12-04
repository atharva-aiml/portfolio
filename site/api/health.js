// GET /api/health -> liveness
const { send } = require('./_http');

module.exports = (req, res) => send(res, 200, { ok: true });
