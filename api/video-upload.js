// POST /api/video-upload
// Body (JSON): { "contentType": "video/mp4", "size": 12345678 }
// Returns: { uploadUrl, pathname, maxBytes } — a presigned URL, valid 10 minutes, for ONE
// private blob. The app PUTs the video there, then calls /api/check-video with the pathname.
// Blobs are deleted right after the check (and expire after 1 day in any case).

const crypto = require('crypto');
const { issueSignedToken, presignUrl } = require('@vercel/blob');
const { rateLimited, clientIp, readJson } = require('./_util');

const MAX_BYTES = 60 * 1024 * 1024;
const TYPES = { 'video/mp4': 'mp4', 'video/quicktime': 'mov', 'video/webm': 'webm' };

async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'method_not_allowed' });
  if (rateLimited(clientIp(req), 5, 'video')) return res.status(429).json({ error: 'rate_limited' });

  const token = process.env.BLOB_READ_WRITE_TOKEN;
  if (!token) return res.status(503).json({ error: 'not_configured' });

  const body = readJson(req);
  const type = body && typeof body.contentType === 'string' ? body.contentType.toLowerCase() : '';
  const size = body && Number(body.size);
  const ext = TYPES[type];
  if (!ext) return res.status(415).json({ error: 'unsupported_type' });
  if (size && size > MAX_BYTES) return res.status(413).json({ error: 'video_too_large' });

  const pathname = `uploads/${crypto.randomBytes(16).toString('hex')}.${ext}`;
  const validUntil = Date.now() + 10 * 60 * 1000;
  try {
    const signed = await issueSignedToken({
      token,
      pathname,
      operations: ['put'],
      validUntil,
      allowedContentTypes: [type],
      maximumSizeInBytes: MAX_BYTES,
    });
    const { presignedUrl } = await presignUrl(signed, {
      operation: 'put',
      access: 'private',
      pathname,
      validUntil,
      allowedContentTypes: [type],
      maximumSizeInBytes: MAX_BYTES,
      ttlDays: 1,
    });
    return res.status(200).json({ uploadUrl: presignedUrl, pathname, contentType: type, maxBytes: MAX_BYTES });
  } catch (e) {
    console.error('video_upload_presign_failed', e && e.message);
    return res.status(502).json({ error: 'upload_unavailable' });
  }
}

module.exports = handler;
