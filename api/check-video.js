// POST /api/check-video
// Body (JSON): { "pathname": "uploads/<32 hex>.mp4" }  (from /api/video-upload, already uploaded)
// Returns: { verdict, confidence, reasons, frames: { total, ai, max, top } }
// The video is sent to Sightengine (AI-generated video model) and deleted from storage afterwards.

const { get, del } = require('@vercel/blob');
const { rateLimited, clientIp, readJson } = require('./_util');

const MAX_BYTES = 60 * 1024 * 1024;
const PATH_RE = /^uploads\/[a-f0-9]{32}\.(mp4|mov|webm)$/;
const MIME = { mp4: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm' };

function summarize(frames) {
  const scores = frames
    .map((f) => (f && f.type && typeof f.type.ai_generated === 'number' ? f.type.ai_generated : null))
    .filter((s) => s !== null);
  if (!scores.length) return null;
  const sorted = scores.slice().sort((a, b) => b - a);
  const k = Math.max(1, Math.ceil(sorted.length / 4));
  const top = sorted.slice(0, k).reduce((a, b) => a + b, 0) / k; // mean of the strongest quarter
  const max = sorted[0];
  const ai = scores.filter((s) => s >= 0.5).length;
  return { total: scores.length, ai, max, top };
}

function buildVerdict(s) {
  let verdict;
  if (s.top >= 0.8) verdict = 'fake';
  else if (s.top <= 0.2 && s.max < 0.5) verdict = 'true';
  else verdict = 'unclear';
  const pct = Math.round(s.top * 100);
  const reasons = [];
  if (verdict === 'fake') reasons.push(`Strong signs of an AI video generator (${pct}% likelihood)`);
  else if (verdict === 'true') reasons.push(`No signs of AI video generation found (${pct}% likelihood)`);
  else reasons.push(`Mixed signals (${pct}% likelihood of AI generation). Not enough to decide`);
  reasons.push(`${s.ai} of ${s.total} sampled frames look AI-generated`);
  reasons.push('AI video detection is less reliable than photo detection. Check the source of the video too');
  // Cap: we never claim more than 90% certainty for video.
  const confidence = Math.min(90, Math.round(Math.max(s.top, 1 - s.top) * 100));
  return { verdict, confidence, reasons };
}

async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'method_not_allowed' });
  if (rateLimited(clientIp(req), 5, 'video-check')) return res.status(429).json({ error: 'rate_limited' });

  const user = process.env.SIGHTENGINE_USER;
  const secret = process.env.SIGHTENGINE_SECRET;
  const token = process.env.BLOB_READ_WRITE_TOKEN;
  if (!user || !secret || !token) return res.status(503).json({ error: 'not_configured' });

  const body = readJson(req);
  const pathname = body && typeof body.pathname === 'string' ? body.pathname : '';
  const m = pathname.match(PATH_RE);
  if (!m) return res.status(400).json({ error: 'invalid_pathname' });

  const cleanup = () => del(pathname, { token }).catch(() => {});
  try {
    const blob = await get(pathname, { access: 'private', token });
    if (!blob || !blob.stream) return res.status(404).json({ error: 'video_not_found' });
    const buf = Buffer.from(await new Response(blob.stream).arrayBuffer());
    if (buf.length < 1000) { await cleanup(); return res.status(400).json({ error: 'invalid_video' }); }
    if (buf.length > MAX_BYTES) { await cleanup(); return res.status(413).json({ error: 'video_too_large' }); }

    const form = new FormData();
    form.append('media', new Blob([buf], { type: MIME[m[1]] }), `video.${m[1]}`);
    form.append('models', 'genai');
    form.append('interval', '2');
    form.append('api_user', user);
    form.append('api_secret', secret);
    const r = await fetch('https://api.sightengine.com/1.0/video/check-sync.json', { method: 'POST', body: form });
    const data = await r.json().catch(() => null);
    await cleanup();

    if (!r.ok || !data || data.status !== 'success') {
      const msg = data && data.error ? String(data.error.message || '') : '';
      console.error('sightengine_video_error', r.status, msg.slice(0, 200));
      if (/duration|too long|length/i.test(msg)) return res.status(413).json({ error: 'video_too_long' });
      return res.status(502).json({ error: 'detector_error' });
    }
    const s = summarize((data.data && data.data.frames) || []);
    if (!s) return res.status(502).json({ error: 'detector_unreadable' });
    const out = buildVerdict(s);
    return res.status(200).json({ ...out, frames: { total: s.total, ai: s.ai, max: +s.max.toFixed(3), top: +s.top.toFixed(3) } });
  } catch (e) {
    await cleanup();
    console.error('check_video_failed', e && e.message);
    return res.status(502).json({ error: 'detector_unreachable' });
  }
}

module.exports = handler;
module.exports.summarize = summarize;
module.exports.buildVerdict = buildVerdict;
