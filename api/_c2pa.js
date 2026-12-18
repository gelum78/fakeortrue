// C2PA / Content Credentials check: reads the manifest, verifies the signature and the
// file hashes, and checks the signer against the official C2PA trust list (plus the
// older Content Credentials interim list, still used by many AI tools).
// Files under api/ that start with "_" are not exposed as endpoints by Vercel.

const fs = require('fs');
const path = require('path');

let native = null;
let settingsJson = null;
let loadError = null;

function load() {
  if (native || loadError) return native;
  try {
    const pkgDir = path.dirname(require.resolve('@contentauth/c2pa-node/package.json'));
    native = require(path.join(pkgDir, 'dist', 'index.node'));
    const dir = path.join(__dirname, '_trust');
    settingsJson = JSON.stringify({
      trust: {
        verify_trust_list: true,
        trust_anchors: fs.readFileSync(path.join(dir, 'anchors.pem'), 'utf8'),
        allowed_list: fs.readFileSync(path.join(dir, 'allowed.pem'), 'utf8'),
        trust_config: fs.readFileSync(path.join(dir, 'store.cfg'), 'utf8'),
      },
      verify: {
        verify_after_reading: true,
        verify_trust: true,
        remote_manifest_fetch: false,
        ocsp_fetch: false,
      },
    });
  } catch (e) {
    loadError = String(e && e.message || e).slice(0, 200);
    native = null;
  }
  return native;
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

async function readC2pa(buf, mimeType) {
  const n = load();
  if (!n) return { available: false, error: loadError };
  try {
    const handle = await Promise.race([
      n.readerFromAsset({ buffer: buf, mimeType: MIME[mimeType] || mimeType }, settingsJson),
      new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 8000)),
    ]);
    if (!handle) return { available: true, present: false };
    const store = JSON.parse(n.readerJson.call(handle));
    return { available: true, ...summarize(store) };
  } catch (e) {
    const msg = String(e && e.message || e);
    // No manifest at all is reported by some versions as an error rather than null
    if (/JumbfNotFound|ManifestNotFound|no.*manifest/i.test(msg)) return { available: true, present: false };
    return { available: true, present: true, state: 'invalid', problems: [msg.slice(0, 120)] };
  }
}

module.exports = { readC2pa, summarize };
