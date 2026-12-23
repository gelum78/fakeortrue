// Shared helpers for the API functions.

const buckets = new Map(); // best-effort per-instance rate limit

function rateLimited(ip, perMinute, scope = 'default') {
  const key = scope + ':' + ip;
  const now = Date.now();
  const list = (buckets.get(key) || []).filter((t) => now - t < 60000);
  list.push(now);
  buckets.set(key, list);
  if (buckets.size > 10000) buckets.clear();
  return list.length > perMinute;
}

function clientIp(req) {
  return String((req.headers['x-forwarded-for'] || '').split(',')[0] || 'unknown').trim();
}

function readJson(req) {
  let body = req.body;
  if (typeof body === 'string') {
    try { body = JSON.parse(body); } catch (e) { body = null; }
  }
  return body && typeof body === 'object' ? body : null;
}

module.exports = { rateLimited, clientIp, readJson };
