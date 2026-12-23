// POST /api/check-video
// Body (JSON): { "pathname": "uploads/<32 hex>.mp4" }  (from /api/video-upload, already uploaded)
// Returns: { verdict, confidence, reasons, frames: { total, ai, max, top } }
// Two modes:
//  - frames (default, works on Sightengine's free plan): up to 6 frames are extracted with ffmpeg
//    and each one is checked with the AI-image model.
//  - video (set SIGHTENGINE_VIDEO_API=1 once on a paid plan): Sightengine's dedicated AI-video model.
// The video is deleted from storage right after the check.

const { get, del } = require('@vercel/blob');
const { execFile } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { rateLimited, clientIp, readJson } = require('./_util');

const MAX_BYTES = 50 * 1024 * 1024;
const MAX_SECONDS = 61;
const FRAMES = 6;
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

function buildVerdict(s, mode = 'video') {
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
  if (mode === 'frames') reasons.push('Frames were checked as still images. Faces swapped or voices cloned in a real video may not be detected');
  reasons.push('AI video detection is less reliable than photo detection. Check the source of the video too');
  // Cap: we never claim more than 90% certainty for video.
  const confidence = Math.min(90, Math.round(Math.max(s.top, 1 - s.top) * 100));
  return { verdict, confidence, reasons };
}


function run(bin, args, timeoutMs) {
  return new Promise((resolve) => {
    execFile(bin, args, { timeout: timeoutMs, maxBuffer: 8 * 1024 * 1024 }, (err, stdout, stderr) => {
      resolve({ err, stdout: String(stdout || ''), stderr: String(stderr || '') });
    });
  });
}

async function extractFrames(buf, ext) {
  const ffmpeg = require('ffmpeg-static');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fot-'));
  const input = path.join(dir, 'in.' + ext);
  fs.writeFileSync(input, buf);
  try {
    const probe = await run(ffmpeg, ['-hide_banner', '-i', input], 15000);
    const m = probe.stderr.match(/Duration:\s*(\d+):(\d+):([\d.]+)/);
    const seconds = m ? +m[1] * 3600 + +m[2] * 60 + parseFloat(m[3]) : 0;
    if (!seconds) return { error: 'invalid_video' };
    if (seconds > MAX_SECONDS) return { error: 'video_too_long' };
    const step = seconds / FRAMES;
    const frames = [];
    for (let i = 0; i < FRAMES; i++) {
      const out = path.join(dir, `f${i}.jpg`);
      const t = Math.min(seconds - 0.05, step * (i + 0.5));
      const r = await run(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-ss', t.toFixed(2), '-i', input, '-frames:v', '1', '-vf', "scale='min(1024,iw)':-2", '-q:v', '3', '-y', out], 15000);
      if (!r.err && fs.existsSync(out)) frames.push(fs.readFileSync(out));
    }
    return { frames, seconds };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

async function imageScore(jpg, user, secret) {
  const form = new FormData();
  form.append('media', new Blob([jpg], { type: 'image/jpeg' }), 'frame.jpg');
  form.append('models', 'genai');
  form.append('api_user', user);
  form.append('api_secret', secret);
  const r = await fetch('https://api.sightengine.com/1.0/check.json', { method: 'POST', body: form });
  const data = await r.json().catch(() => null);
  if (!r.ok || !data || data.status !== 'success' || !data.type || typeof data.type.ai_generated !== 'number') return null;
  return data.type.ai_generated;
}

async function checkByFrames(buf, ext, user, secret) {
  const ex = await extractFrames(buf, ext);
  if (ex.error) return ex;
  if (!ex.frames.length) return { error: 'invalid_video' };
  const scores = [];
  for (let i = 0; i < ex.frames.length; i += 2) { // two at a time
    const part = await Promise.all(ex.frames.slice(i, i + 2).map((f) => imageScore(f, user, secret).catch(() => null)));
    scores.push(...part);
  }
  const frames = scores.filter((x) => x !== null).map((x) => ({ type: { ai_generated: x } }));
  if (!frames.length) return { error: 'detector_error' };
  return { frames };
}

async function checkByVideoApi(buf, ext, user, secret) {
  const form = new FormData();
  form.append('media', new Blob([buf], { type: MIME[ext] }), `video.${ext}`);
  form.append('models', 'genai');
  form.append('interval', '2');
  form.append('api_user', user);
  form.append('api_secret', secret);
  const r = await fetch('https://api.sightengine.com/1.0/video/check-sync.json', { method: 'POST', body: form });
  const data = await r.json().catch(() => null);
  if (!r.ok || !data || data.status !== 'success') {
    const msg = data && data.error ? String(data.error.message || '') : '';
    console.error('sightengine_video_error', r.status, msg.slice(0, 200));
    if (/free plan|not available|access/i.test(msg)) return { error: 'plan' };
    if (/duration|too long|length/i.test(msg)) return { error: 'video_too_long' };
    return { error: 'detector_error' };
  }
  return { frames: (data.data && data.data.frames) || [] };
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

    let mode = process.env.SIGHTENGINE_VIDEO_API === '1' ? 'video' : 'frames';
    let out = mode === 'video' ? await checkByVideoApi(buf, m[1], user, secret) : null;
    if (!out || out.error === 'plan') { mode = 'frames'; out = await checkByFrames(buf, m[1], user, secret); }
    await cleanup();
    if (out.error) {
      const status = out.error === 'video_too_long' ? 413 : out.error === 'invalid_video' ? 400 : 502;
      return res.status(status).json({ error: out.error });
    }
    const s = summarize(out.frames);
    if (!s) return res.status(502).json({ error: 'detector_unreadable' });
    const v = buildVerdict(s, mode);
    return res.status(200).json({ ...v, mode, frames: { total: s.total, ai: s.ai, max: +s.max.toFixed(3), top: +s.top.toFixed(3) } });
  } catch (e) {
    await cleanup();
    console.error('check_video_failed', e && e.message);
    return res.status(502).json({ error: 'detector_unreachable' });
  }
}

module.exports = handler;
module.exports.summarize = summarize;
module.exports.buildVerdict = buildVerdict;
module.exports.extractFrames = extractFrames;
