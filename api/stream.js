// Same-origin stream/download passthrough to Bera API play/download.
//
// The video element and download links cannot set an x-api-key header,
// so play/download used to go direct to Bera API with ?api_key= in the
// URL. That cannot carry the server-side test key (its value must never
// reach the page). This endpoint keeps everything same-origin instead:
//   - buyer-pasted key: sent by the browser as the bera_api_key cookie
//     (set by the page from localStorage; same-origin only) or an
//     x-api-key header, and forwarded upstream — unlimited per plan;
//   - no buyer key: the server-side BERA_TEST_KEY env (limited test
//     key, 50 requests/day per IP) is injected here, server-side only;
//   - neither: 401 API_KEY_REQUIRED, upstream not called.
// Range requests are forwarded and 200/206 + content headers passed
// back so seeking/resume work. Upstream 401/429 pass through with an
// honest message (small HTML page for a download click, JSON for the
// player). Responses are private/no-store: authorized per key.
const { Readable } = require('stream');

const API = 'https://bera-api.vercel.app';
// /api/movies/play/<id> or /api/movies/download/<id>, optional query.
// <id> may itself contain slashes (e.g. tv/119051/1/1 forms).
const ALLOWED = /^\/api\/movies\/(play|download)\/[A-Za-z0-9._~%/-]+(\?[A-Za-z0-9._~%&=+-]*)?$/;

function cookieKey(req) {
  const raw = String((req.headers && req.headers.cookie) || '');
  for (const part of raw.split(';')) {
    const eq = part.indexOf('=');
    if (eq < 0) continue;
    if (part.slice(0, eq).trim() === 'bera_api_key') {
      try { return decodeURIComponent(part.slice(eq + 1).trim()); }
      catch (e) { return part.slice(eq + 1).trim(); }
    }
  }
  return '';
}

function forwardRateHeaders(upstream, res) {
  if (!upstream || !upstream.headers || typeof upstream.headers.forEach !== 'function') return;
  upstream.headers.forEach((value, name) => {
    const n = String(name).toLowerCase();
    if (n.startsWith('x-ratelimit-') || n.startsWith('ratelimit-') ||
        n.startsWith('x-rate-limit-') || n === 'retry-after') {
      res.setHeader(name, value);
    }
  });
}

function fail(req, res, status, code, message) {
  res.setHeader('Cache-Control', 'private, no-store');
  const accept = String((req.headers && req.headers.accept) || '');
  if (accept.includes('text/html')) {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    return res.status(status).send(
      '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">' +
      '<meta name="viewport" content="width=device-width, initial-scale=1">' +
      '<title>BERA MOVIES</title></head>' +
      '<body style="background:#070b12;color:#f2f6fb;font-family:system-ui,sans-serif;padding:32px 20px;max-width:560px;margin:auto">' +
      '<h1 style="font-size:24px">' + (status === 429 ? 'Daily test limit reached' : 'Bera API key required') + '</h1>' +
      '<p style="color:#c9d7e6;line-height:1.55">' + message + '</p>' +
      '<p><a href="https://bera-api.vercel.app/pricing" style="color:#f5c518;font-weight:700">Get a Starter/Yearly key for unlimited</a></p>' +
      '<p><a href="/" style="color:#93a5ba">← Back to Bera Movies</a></p>' +
      '</body></html>'
    );
  }
  return res.status(status).json({ success: false, code, error: message });
}

const handler = async (req, res) => {
  const path = String((req.query && req.query.path) || '');
  if (!ALLOWED.test(path) || path.includes('..')) {
    return res.status(400).json({ success: false, error: 'Path not allowed' });
  }
  const userKey = String((req.headers && (req.headers['x-api-key'] || req.headers['X-Api-Key'])) || '').trim() || cookieKey(req).trim();
  const apiKey = userKey || String(process.env.BERA_TEST_KEY || '').trim();
  if (!apiKey) {
    return fail(req, res, 401, 'API_KEY_REQUIRED',
      'Bera API key required. Get a key at https://bera-api.vercel.app/pricing');
  }
  const headers = { 'x-api-key': apiKey };
  // Download honours Range upstream (206 verified live); play 502s
  // upstream when a Range header is forwarded (verified live), so play
  // is served as a plain 200 stream — ignoring Range is valid HTTP and
  // the player buffers sequentially.
  const isDownload = path.startsWith('/api/movies/download/');
  const range = req.headers && (req.headers.range || req.headers.Range);
  if (range && isDownload) headers.range = range;
  let r;
  try {
    r = await fetch(API + path, { headers, method: req.method === 'HEAD' ? 'HEAD' : 'GET' });
  } catch (e) {
    return res.status(502).json({ success: false, error: 'Bera API unreachable: ' + (e && e.message) });
  }
  if (r.status === 401 || r.status === 429) {
    forwardRateHeaders(r, res);
    let message = r.status === 401
      ? 'Invalid or expired Bera API key. Get a key at https://bera-api.vercel.app/pricing'
      : 'Daily test limit reached (50 requests/day). Paste a Starter/Yearly key for unlimited: https://bera-api.vercel.app/pricing';
    let code = r.status === 401 ? 'API_KEY_INVALID' : 'RATE_LIMITED';
    try {
      const d = await r.json();
      if (d && typeof d === 'object') { code = d.code || code; message = d.error || message; }
    } catch (e) { /* keep defaults */ }
    return fail(req, res, r.status, code, message);
  }
  if (!r.ok && r.status !== 206) {
    return res.status(502).json({ success: false, error: 'Bera API stream failed: HTTP ' + r.status });
  }
  res.status(r.status);
  res.setHeader('Cache-Control', 'private, no-store');
  forwardRateHeaders(r, res);
  for (const name of ['content-type', 'content-length', 'content-range', 'accept-ranges', 'content-disposition']) {
    const v = r.headers.get(name);
    if (v) res.setHeader(name, v);
  }
  if (!r.headers.get('accept-ranges')) res.setHeader('Accept-Ranges', 'bytes');
  if (req.method === 'HEAD' || !r.body) return res.end();
  const nodeStream = Readable.fromWeb(r.body);
  nodeStream.on('error', () => { try { res.end(); } catch (e) { /* already closed */ } });
  req.on('close', () => { try { nodeStream.destroy(); } catch (e) { /* noop */ } });
  return nodeStream.pipe(res);
};

// Long streams/downloads need the longest function window available.
handler.config = { maxDuration: 60 };
module.exports = handler;
