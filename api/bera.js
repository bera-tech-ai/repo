// Same-origin proxy to Bera API with retries — fixes intermittent
// "Failed to fetch" on mobile browsers (CORS/cold-start/network drops).
//
// Test screen works by default: when the browser sends no x-api-key
// header, this proxy injects the server-side BERA_TEST_KEY env var
// (limited test key: 50 requests/day per IP, revocable in admin). The
// test key value lives ONLY in Vercel env — never in page source,
// localStorage, or this code. A buyer-pasted key (x-api-key header from
// their localStorage) overrides the test key and is unlimited per plan.
// No user key AND no env -> 401 API_KEY_REQUIRED without calling
// upstream. Upstream 401/429 pass straight through (no retry) so the
// page can show the key screen / honest test-limit message.
// Rate-limit headers from upstream are forwarded so the page can show
// remaining test requests. Responses are never shared-cached: they are
// authorized per key.
const API = 'https://bera-api.vercel.app';
const ALLOWED = /^\/api\/movies\/(search|home|top10|detail|trending|discover|list|series|suggest)(\?|$)/;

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

module.exports = async (req, res) => {
  const path = String((req.query && req.query.path) || '');
  if (!ALLOWED.test(path)) return res.status(400).json({ success: false, error: 'Path not allowed' });
  const userKey = String((req.headers && (req.headers['x-api-key'] || req.headers['X-Api-Key'])) || '').trim();
  const apiKey = userKey || String(process.env.BERA_TEST_KEY || '').trim();
  if (!apiKey) {
    res.setHeader('Cache-Control', 'private, no-store');
    return res.status(401).json({
      success: false,
      code: 'API_KEY_REQUIRED',
      error: 'Bera API key required. Get a key at https://bera-api.vercel.app/pricing'
    });
  }
  let lastErr;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 20000);
      const r = await fetch(API + path, {
        signal: ctrl.signal,
        headers: { accept: 'application/json', 'x-api-key': apiKey }
      });
      clearTimeout(t);
      const text = await r.text();
      if (r.status === 401 || r.status === 429) {
        // Invalid/expired key or test-key daily limit: pass through
        // immediately, do not retry (retrying would burn test quota).
        res.setHeader('Content-Type', 'application/json');
        res.setHeader('Cache-Control', 'private, no-store');
        forwardRateHeaders(r, res);
        let body = text;
        try {
          const d = JSON.parse(text);
          if (!d || typeof d !== 'object') throw new Error('not json');
          d.success = false;
          if (r.status === 401) {
            d.code = d.code || 'API_KEY_INVALID';
            d.error = d.error || 'Invalid or expired Bera API key. Get a key at https://bera-api.vercel.app/pricing';
          } else {
            d.code = d.code || 'RATE_LIMITED';
            d.error = d.error || 'Daily test limit reached (50 requests/day). Paste a Starter/Yearly key for unlimited: https://bera-api.vercel.app/pricing';
          }
          body = JSON.stringify(d);
        } catch (e) {
          body = JSON.stringify(r.status === 401 ? {
            success: false,
            code: 'API_KEY_INVALID',
            error: 'Invalid or expired Bera API key. Get a key at https://bera-api.vercel.app/pricing'
          } : {
            success: false,
            code: 'RATE_LIMITED',
            error: 'Daily test limit reached (50 requests/day). Paste a Starter/Yearly key for unlimited: https://bera-api.vercel.app/pricing'
          });
        }
        return res.status(r.status).send(body);
      }
      if (!r.ok) throw new Error('HTTP ' + r.status);
      res.setHeader('Content-Type', 'application/json');
      res.setHeader('Cache-Control', 'private, no-store');
      forwardRateHeaders(r, res);
      return res.status(200).send(text);
    } catch (e) { lastErr = e; await new Promise(r => setTimeout(r, 600 * (attempt + 1))); }
  }
  return res.status(502).json({ success: false, error: 'Bera API unreachable: ' + (lastErr && lastErr.message) });
};
