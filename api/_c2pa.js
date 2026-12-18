// C2PA / Content Credentials check: reads the manifest, verifies the signature and the
// file hashes, and checks the signer against the official C2PA trust list (plus the
// older Content Credentials interim list, still used by many AI tools).
// Files under api/ that start with "_" are not exposed as endpoints by Vercel.

const fs = require('fs');
const path = require('path');

let lib = null;      // { Reader, ctx }
let loadError = null;

async function load() {
  if (lib || loadError) return lib;
  try {
    const { Reader, Context } = await import('@contentauth/c2pa-node');
    const dir = path.join(__dirname, '_trust');
    const read = (f) => fs.readFileSync(path.join(dir, f), 'utf8');
    const mk = (remote) => new Context({
      trust: {
        verifyTrustList: true,
        trustAnchors: read('anchors.pem'),
        allowedList: read('allowed.pem'),
        trustConfig: read('store.cfg'),
      },
      verify: {
        verifyAfterReading: true,
        verifyTrust: true,
        remoteManifestFetch: remote,
        ocspFetch: false,
      },
    });
    lib = { Reader, ctx: mk(false), ctxRemote: mk(true) };
  } catch (e) {
    loadError = String((e && e.message) || e).slice(0, 200);
  }
  return lib;
}

const AI_TYPES = /trainedAlgorithmicMedia|algorithmicMedia/i;
const COMPOSITE_AI = /compositeWithTrainedAlgorithmicMedia|compositeSynthetic/i;
const CAPTURE = /digitalCapture|negativeFilm|positiveFilm|print/i;

function actionsOf(manifest) {
  const out = [];
  for (const a of manifest.assertions || []) {
    if (!/^c2pa\.actions/.test(a.label || '')) continue;
    for (const act of (a.data && a.data.actions) || []) out.push(act);
  }
  return out;
}

function failures(store) {
  const r = store.validation_results && store.validation_results.activeManifest;
  const list = r ? r.failure || [] : store.validation_status || [];
  return list.map((s) => s.code).filter(Boolean);
}

// Pure function, testable without the native library.
function summarize(store) {
  const m = store && store.manifests && store.manifests[store.active_manifest];
  if (!m) return { present: false };

  const sig = m.signature_info || {};
  const gen = (m.claim_generator_info && m.claim_generator_info[0] && m.claim_generator_info[0].name) ||
    String(m.claim_generator || '').split(/[ /]/)[0] || null;
  const acts = actionsOf(m);
  const types = acts.map((a) => a.digitalSourceType || (a.parameters && a.parameters.digitalSourceType) || '').filter(Boolean);
  const fails = failures(store);

  let state = String(store.validation_state || '').toLowerCase(); // trusted | valid | invalid
  if (!state) state = fails.length ? 'invalid' : 'valid';
  const untrustedOnly = fails.length > 0 && fails.every((c) => /signingCredential\.(untrusted|ocsp)|timeStamp\.untrusted/.test(c));
  if (state === 'invalid' && untrustedOnly) state = 'valid';

  return {
    present: true,
    state,                                   // trusted: known signer, intact; valid: intact, unknown signer; invalid: broken
    signer: sig.issuer || sig.common_name || null,
    signed_at: sig.time || null,
    tool: gen,
    ai_generated: types.some((t) => AI_TYPES.test(t) && !COMPOSITE_AI.test(t)),
    ai_edited: types.some((t) => COMPOSITE_AI.test(t)),
    camera_capture: types.some((t) => CAPTURE.test(t)),
    problems: fails.filter((c) => !/untrusted|ocsp/i.test(c)).slice(0, 5),
  };
}

const MIME = { 'image/jpeg': 'image/jpeg', 'image/png': 'image/png', 'image/webp': 'image/webp' };

// Credentials kept online instead of inside the file: only fetched from known hosts.
const REMOTE_HOSTS = /^(cai-manifests\.adobe\.com|[a-z0-9-]+\.contentcredentials\.org)$/i;

function withTimeout(p, ms) {
  return Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))]);
}

async function readC2pa(buf, mimeType) {
  const l = await load();
  if (!l) return { available: false, error: loadError };
  const asset = { buffer: buf, mimeType: MIME[mimeType] || mimeType };
  try {
    let reader;
    try {
      reader = await withTimeout(l.Reader.fromAsset(asset, l.ctx), 8000);
    } catch (e) {
      const m = /remote manifests? from url (https:\/\/[^\s"']+)/i.exec(String((e && e.message) || e));
      if (!m) throw e;
      let host = '';
      try { host = new URL(m[1]).hostname; } catch (_) { /* bad url */ }
      if (!REMOTE_HOSTS.test(host)) return { available: true, present: true, state: 'remote', remote_host: host || null };
      reader = await withTimeout(l.Reader.fromAsset(asset, l.ctxRemote), 10000);
    }
    if (!reader) return { available: true, present: false };
    return { available: true, ...summarize(reader.json()) };
  } catch (e) {
    const msg = String((e && e.message) || e);
    // Some versions report "no manifest" as an error rather than null
    if (/JumbfNotFound|ManifestNotFound|no.*manifest|not.*found/i.test(msg)) return { available: true, present: false };
    if (/timeout/.test(msg)) return { available: false, error: 'timeout' };
    return { available: true, present: true, state: 'invalid', problems: [msg.slice(0, 120)] };
  }
}

module.exports = { readC2pa, summarize };
