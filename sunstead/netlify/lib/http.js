// Small helpers so every function returns the same shape.
const json = (statusCode, body) => ({
  statusCode,
  headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  body: JSON.stringify(body),
});

function bearer(event) {
  const h = event.headers && (event.headers.authorization || event.headers.Authorization);
  return h && h.startsWith('Bearer ') ? h.slice(7) : null;
}

function parseBody(event) {
  if (!event.body) return {};
  const raw = event.isBase64Encoded ? Buffer.from(event.body, 'base64').toString('utf8') : event.body;
  try { return JSON.parse(raw); } catch { return null; }
}

module.exports = { json, bearer, parseBody };
