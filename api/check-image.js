// POST /api/check-image
// Body (JSON): { "image": "<base64 or data URL>" }   (max ~3.3 MB of image data)
// Returns: { verdict: "fake"|"unclear"|"true", confidence: 0-100, ai_score: 0-1, reasons: [...], signals: {...} }

const { readC2pa } = require('./_c2pa');

const MAX_BYTES = 3.3 * 1024 * 1024; // keeps the JSON body under Vercel's 4.5 MB limit
const hits = new Map(); // best-effort per-instance rate limit

function rateLimited(ip) {
  const now = Date.now();
  const list = (hits.get(ip) || []).filter((t) => now - t < 60000);
  list.push(now);
  hits.set(ip, list);
  if (hits.size > 5000) hits.clear();
  return list.length > 10;
}

function sniff(buf) {
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8) return { type: 'image/jpeg', ext: 'jpg' };
  if (buf.length > 7 && buf.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return { type: 'image/png', ext: 'png' };
  if (buf.length > 11 && buf.slice(0, 4).toString() === 'RIFF' && buf.slice(8, 12).toString() === 'WEBP') return { type: 'image/webp', ext: 'webp' };
  return null;
}

// Presence of metadata only. This does NOT validate signatures.
function metadataSignals(buf) {
  const head = buf.slice(0, Math.min(buf.length, 2 * 1024 * 1024)).toString('latin1');
  return {
    c2pa_present: head.includes('c2pa') || head.includes('jumb'),
    exif_present: head.includes('Exif\u0000\u0000'),
    ai_tool_tag: /(midjourney|dall[-· ]?e|stable ?diffusion|firefly|imagen|gemini)/i.test(head),
  };
}

function c2paReasons(c2) {
  const r = [];
  if (!c2 || c2.available === false) return null; // fall back to the metadata hint
  if (!c2.present) { r.push('No Content Credentials (C2PA) origin data in the file'); return r; }
  const who = c2.signer ? ` signed by ${c2.signer}` : '';
  const tool = c2.tool ? ` (${c2.tool})` : '';
  if (c2.state === 'remote') {
    r.push('Content Credentials point to a record stored online on an unknown server, so they were not checked');
    return r;
  }
  if (c2.state === 'invalid') {
    r.push('Content Credentials are present but do not check out: the file was changed after it was signed, or the signature is broken');
    if (c2.ai_generated || c2.ai_edited) r.push(`Those credentials${c2.signer ? ' (from ' + c2.signer + ')' : ''} also say AI was used to ${c2.ai_generated ? 'make' : 'edit'} the image`);
    return r;
  }
  const trust = c2.state === 'trusted' ? 'valid, from a signer on the official C2PA trust list' : 'intact, but the signer is not on the C2PA trust list';
  if (c2.ai_generated) r.push(`Content Credentials${who} say this image was made with AI${tool}. Signature ${trust}`);
  else if (c2.ai_edited) r.push(`Content Credentials${who} say this image was edited with AI${tool}. Signature ${trust}`);
  else if (c2.camera_capture) r.push(`Content Credentials${who} say this photo was taken with a camera${tool}. Signature ${trust}`);
  else r.push(`Content Credentials${who} found${tool}. Signature ${trust}`);
  return r;
}

function buildVerdict(score, sig, c2) {
  const reasons = [];
  let verdict;
  if (score >= 0.8) verdict = 'fake';
  else if (score <= 0.2) verdict = 'true';
  else verdict = 'unclear';

  const ok = c2 && c2.present && (c2.state === 'trusted' || c2.state === 'valid');
  // A signed declaration from the tool itself outweighs the statistical detector.
  if (ok && (c2.ai_generated || c2.ai_edited)) verdict = 'fake';
  else if (ok && c2.state === 'trusted' && c2.camera_capture && score < 0.8) verdict = 'true';
  const broken = c2 && c2.present && c2.state === 'invalid';
  if (broken && verdict === 'true') verdict = 'unclear'; // changed after signing: don't vouch for it

  const pct = Math.round(score * 100);
  if (score >= 0.8) reasons.push(`Strong signs of an AI image generator (${pct}% likelihood)`);
  else if (score <= 0.2) reasons.push(`No signs of AI generation found (${pct}% likelihood)`);
  else reasons.push(`Mixed signals (${pct}% likelihood of AI generation). Not enough to decide`);

  const cr = c2paReasons(c2);
  if (cr) { if (ok && (c2.ai_generated || c2.ai_edited || c2.camera_capture)) reasons.unshift(...cr); else reasons.push(...cr); }
  if (sig.ai_tool_tag) reasons.push('The file metadata mentions an AI image tool');
  if (!cr) {
    if (sig.c2pa_present) reasons.push('Content Credentials (C2PA) data found in the file. Signature could not be checked');
    else reasons.push('No Content Credentials (C2PA) origin data in the file');
  }
  if (!sig.exif_present) reasons.push('No camera data (EXIF). Common for AI images, but also for photos re-saved by apps');

  let confidence = Math.round(Math.max(score, 1 - score) * 100);
  if (ok && c2.state === 'trusted' && (c2.ai_generated || c2.ai_edited || c2.camera_capture)) confidence = Math.max(confidence, 95);
  else if (ok && (c2.ai_generated || c2.ai_edited)) confidence = Math.max(confidence, 85);
  if (broken && verdict !== 'fake') confidence = Math.min(confidence, 60);
  return { verdict, confidence, reasons };
}

async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'method_not_allowed' });

  const ip = String((req.headers['x-forwarded-for'] || '').split(',')[0] || 'unknown').trim();
  if (rateLimited(ip)) return res.status(429).json({ error: 'rate_limited' });

  const user = process.env.SIGHTENGINE_USER;
  const secret = process.env.SIGHTENGINE_SECRET;
  const previewNoKeys = (!user || !secret) && process.env.VERCEL_ENV !== 'production';
  if ((!user || !secret) && !previewNoKeys) return res.status(500).json({ error: 'not_configured' });

  let body = req.body;
  if (typeof body === 'string') {
    try { body = JSON.parse(body); } catch (e) { body = null; }
  }
  if (!body || typeof body.image !== 'string') return res.status(400).json({ error: 'missing_image' });

  const b64 = body.image.replace(/^data:[^;]+;base64,/, '');
  const buf = Buffer.from(b64, 'base64');
  if (buf.length < 100) return res.status(400).json({ error: 'invalid_image' });
  if (buf.length > MAX_BYTES) return res.status(413).json({ error: 'image_too_large' });
  const kind = sniff(buf);
  if (!kind) return res.status(415).json({ error: 'unsupported_type' });

  const signals = metadataSignals(buf);
  const c2paP = readC2pa(buf, kind.type).catch(() => ({ available: false }));

  if (previewNoKeys) { // preview deployments have no detector keys: test the C2PA part alone
    const c2pa = await c2paP;
    return res.status(200).json({ preview_c2pa_only: true, c2pa, signals });
  }

  let score;
  try {
    const form = new FormData();
    form.append('media', new Blob([buf], { type: kind.type }), `upload.${kind.ext}`);
    form.append('models', 'genai');
    form.append('api_user', user);
    form.append('api_secret', secret);
    const r = await fetch('https://api.sightengine.com/1.0/check.json', { method: 'POST', body: form });
    const data = await r.json().catch(() => null);
    if (!r.ok || !data || data.status !== 'success' || !data.type || typeof data.type.ai_generated !== 'number') {
      return res.status(502).json({ error: 'detector_error' });
    }
    score = data.type.ai_generated;
  } catch (e) {
    return res.status(502).json({ error: 'detector_unreachable' });
  }

  const c2pa = await c2paP;
  const v = buildVerdict(score, signals, c2pa);
  if (c2pa.available) signals.c2pa_present = !!c2pa.present;
  const { error, ...c2paPublic } = c2pa;
  if (error && process.env.VERCEL_ENV !== 'production') c2paPublic.debug = error;
  return res.status(200).json({ ...v, ai_score: Math.round(score * 1000) / 1000, signals, c2pa: c2paPublic });
}

module.exports = handler;
module.exports.buildVerdict = buildVerdict;
module.exports.metadataSignals = metadataSignals;
