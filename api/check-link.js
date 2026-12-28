// POST /api/check-link
// Body (JSON): { "url": "https://www.tiktok.com/@user/video/123..." }
// Reads only what the platform publishes openly about a post (oEmbed or Open Graph tags):
// author, caption and cover image. It never downloads the video itself.
// The cover image is checked for AI generation; the caption is returned so the app can
// fact-check it with /api/check-news and /api/analyze-claim.
// Returns: { verdict, confidence, reasons, sources, post: { platform, author, caption, thumbnail, url } }
//   verdict is about the cover image; "unclear" with no score when no image could be read.

const { rateLimited, clientIp, readJson } = require('./_util');

const PLATFORMS = [
  { id: 'TikTok', hosts: ['tiktok.com'], oembed: (u) => 'https://www.tiktok.com/oembed?url=' + encodeURIComponent(u) },
  { id: 'YouTube', hosts: ['youtube.com', 'youtu.be'], oembed: (u) => 'https://www.youtube.com/oembed?format=json&url=' + encodeURIComponent(u) },
  { id: 'X', hosts: ['x.com', 'twitter.com'], oembed: (u) => 'https://publish.twitter.com/oembed?omit_script=1&url=' + encodeURIComponent(u) },
  { id: 'Instagram', hosts: ['instagram.com'] },
  { id: 'Facebook', hosts: ['facebook.com', 'fb.watch', 'fb.com'] },
];

const UA = 'Mozilla/5.0 (compatible; FakeOrTrueBot/1.0; +https://fakeortrue.app)';

function platformOf(host) {
  host = host.toLowerCase();
  return PLATFORMS.find((p) => p.hosts.some((h) => host === h || host.endsWith('.' + h))) || null;
}

function decode(s) {
  return String(s || '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'")
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/[ \t]+/g, ' ').replace(/\s*\n\s*/g, '\n').trim();
}

function meta(html, prop) {
  const re = new RegExp(`<meta[^>]+(?:property|name)=["']${prop}["'][^>]*>`, 'i');
  const tag = html.match(re);
  if (!tag) return '';
  const c = tag[0].match(/content=["']([^"']*)["']/i);
  return c ? decode(c[1]) : '';
}


// TikTok embeds the post's public data (caption, author, cover) as JSON in its page.
function tiktokItem(html) {
  const m = html.match(/<script[^>]+id=["']__UNIVERSAL_DATA_FOR_REHYDRATION__["'][^>]*>([\s\S]*?)<\/script>/i);
  if (!m) return null;
  try {
    const data = JSON.parse(m[1]);
    const scope = data.__DEFAULT_SCOPE__ || {};
    const detail = scope['webapp.video-detail'] || {};
    const item = detail.itemInfo && detail.itemInfo.itemStruct;
    return item && (item.desc || (item.video && item.video.cover)) ? item : null;
  } catch (e) {
    return null;
  }
}

async function fetchText(url, ms = 8000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try {
    const r = await fetch(url, { headers: { 'User-Agent': UA, 'Accept-Language': 'en' }, redirect: 'follow', signal: ctrl.signal });
    const finalHost = new URL(r.url).hostname;
    return { ok: r.ok, status: r.status, text: r.ok ? (await r.text()).slice(0, 600000) : '', finalHost, finalUrl: r.url };
  } finally {
    clearTimeout(t);
  }
}

async function readPost(url, platform) {
  const post = { platform: platform.id, url, author: '', caption: '', thumbnail: '' };
  if (platform.oembed) {
    try {
      const r = await fetchText(platform.oembed(url));
      if (r.ok) {
        const j = JSON.parse(r.text);
        post.author = decode(j.author_name || '');
        post.thumbnail = typeof j.thumbnail_url === 'string' ? j.thumbnail_url : '';
        if (platform.id === 'X') {
          const p = String(j.html || '').match(/<p[^>]*>([\s\S]*?)<\/p>/i);
          post.caption = decode(p ? p[1] : '').replace(/\s*pic\.twitter\.com\/\S+/g, '');
        } else {
          post.caption = decode(j.title || '');
        }
        if (post.caption || post.thumbnail) return post;
      }
    } catch (e) { /* fall through to Open Graph */ }
  }
  // Open Graph tags (Instagram, Facebook, and fallback). Only follow redirects that stay on the platform.
  let r = await fetchText(url);
  if (!r.ok || !platformOf(r.finalHost)) return post;
  if (platform.id === 'TikTok') {
    let item = tiktokItem(r.text);
    // Photo (carousel) posts load their data in the browser; the same post under /video/<id> includes it.
    const photo = !item && r.finalUrl.match(/^(https:\/\/www\.tiktok\.com\/@[^/]+)\/photo\/(\d+)/);
    if (photo) {
      r = await fetchText(`${photo[1]}/video/${photo[2]}`);
      if (r.ok) item = tiktokItem(r.text);
    }
    if (item) {
      post.caption = decode(item.desc || '');
      post.author = item.author && item.author.uniqueId ? '@' + item.author.uniqueId : '';
      const v = item.video || {};
      post.thumbnail = typeof (v.originCover || v.cover) === 'string' ? (v.originCover || v.cover) : '';
      const imgs = (item.imagePost && item.imagePost.images) || [];
      post.images = imgs
        .map((im) => im && im.imageURL && im.imageURL.urlList && im.imageURL.urlList[0])
        .filter((u) => typeof u === 'string' && /^https:\/\//.test(u))
        .slice(0, 3);
      if (post.images.length) post.thumbnail = post.images[0];
      return post;
    }
  }
  post.thumbnail = meta(r.text, 'og:image') || meta(r.text, 'twitter:image');
  post.caption = meta(r.text, 'og:description') || meta(r.text, 'description') || meta(r.text, 'og:title');
  post.author = post.author || meta(r.text, 'og:site_name');
  return post;
}

async function checkImageUrl(imageUrl, user, secret) {
  const q = new URLSearchParams({ url: imageUrl, models: 'genai', api_user: user, api_secret: secret });
  const r = await fetch('https://api.sightengine.com/1.0/check.json?' + q.toString());
  const data = await r.json().catch(() => null);
  if (!r.ok || !data || data.status !== 'success' || !data.type || typeof data.type.ai_generated !== 'number') return null;
  return data.type.ai_generated;
}

async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'method_not_allowed' });
  if (rateLimited(clientIp(req), 10, 'link')) return res.status(429).json({ error: 'rate_limited' });

  const user = process.env.SIGHTENGINE_USER;
  const secret = process.env.SIGHTENGINE_SECRET;
  if (!user || !secret) return res.status(503).json({ error: 'not_configured' });

  const body = readJson(req);
  let raw = body && typeof body.url === 'string' ? body.url.trim() : '';
  const found = raw.match(/https?:\/\/[^\s<>"']+/i); // tolerate "Look at this! https://..." from share sheets
  if (found) raw = found[0];
  let u;
  try { u = new URL(raw); } catch (e) { return res.status(400).json({ error: 'invalid_url' }); }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return res.status(400).json({ error: 'invalid_url' });
  u.protocol = 'https:';
  const platform = platformOf(u.hostname);
  if (!platform) return res.status(422).json({ error: 'unsupported_platform' });

  let post;
  try {
    post = await readPost(u.toString(), platform);
  } catch (e) {
    return res.status(502).json({ error: 'post_unreachable' });
  }
  if (!post.caption && !post.thumbnail) return res.status(404).json({ error: 'post_unreadable', platform: platform.id });

  const sources = [{ publisher: platform.id, title: post.author ? `Post by ${post.author}` : 'Original post', url: post.url }];
  const reasons = [];
  let verdict = 'unclear';
  let confidence = 0;

  let score = null;
  const photos = Array.isArray(post.images) && post.images.length ? post.images : null;
  const hasImage = photos ? true : /^https:\/\//i.test(post.thumbnail);
  let checked = 0;
  if (photos) {
    const scores = await Promise.all(photos.map((u) => checkImageUrl(u, user, secret).catch(() => null)));
    const ok = scores.filter((x) => x !== null);
    checked = ok.length;
    if (ok.length) score = Math.max(...ok);
  } else if (hasImage) {
    try { score = await checkImageUrl(post.thumbnail, user, secret); } catch (e) { score = null; }
  }
  const what = photos ? (checked > 1 ? `the ${checked} photos of this post` : 'the photo of this post') : 'the cover image';
  const What = what.charAt(0).toUpperCase() + what.slice(1);
  if (score !== null) {
    const pct = Math.round(score * 100);
    if (score >= 0.8) { verdict = 'fake'; reasons.push(`${What} ${photos && checked > 1 ? 'show' : 'shows'} strong signs of AI generation (${pct}% likelihood${photos && checked > 1 ? ', highest score' : ''})`); }
    else if (score <= 0.2) { verdict = 'true'; reasons.push(`No signs of AI generation in ${what} (${pct}% likelihood)`); }
    else reasons.push(`Mixed signals in ${what} (${pct}% likelihood of AI generation)`);
    confidence = Math.min(85, Math.round(Math.max(score, 1 - score) * 100));
    if (!photos) reasons.push('Only the cover image was checked, not the whole video. To check the video, save it and pick it in the Video tab');
  } else if (hasImage) {
    reasons.push(`${What} could not be checked right now`);
  } else {
    reasons.push(`${platform.id} did not share an image of this post that we could check`);
  }

  return res.status(200).json({ verdict, confidence, reasons, sources, post });
}

module.exports = handler;
module.exports.platformOf = platformOf;
module.exports.decode = decode;
