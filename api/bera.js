// Same-origin proxy to Bera API with retries — fixes intermittent
// "Failed to fetch" on mobile browsers (CORS/cold-start/network drops).
//
// Bera API is key-only: the browser sends the user's own BERA-XXXXXX key
// in the x-api-key header (stored only in their localStorage, never in
// code), and this proxy forwards it upstream. No key -> 401 here without
// calling upstream. An upstream 401 is passed straight through (no retry)
// so the page can show the key-required screen. Responses are never
// shared-cached: they are authorized per key.
const API = 'https://bera-api.vercel.app';
const ALLOWED = /^\/api\/movies\/(search|home|top10|detail|trending|discover|list|series|suggest)(\?|$)/;
module.exports = async (req, res) => {
  const path = String((req.query && req.query.path) || '');
  if (!ALLOWED.test(path)) return res.status(400).json({ success: false, error: 'Path not allowed' });
  const apiKey = String((req.headers && (req.headers['x-api-key'] || req.headers['X-Api-Key'])) || '').trim();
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
      if (r.status === 401) {
        // Invalid/expired key: pass through immediately, do not retry.
        res.setHeader('Content-Type', 'application/json');
        res.setHeader('Cache-Control', 'private, no-store');
        let body = text;
        try {
          const d = JSON.parse(text);
          if (!d || typeof d !== 'object') throw new Error('not json');
          d.success = false;
          d.code = d.code || 'API_KEY_INVALID';
          d.error = d.error || 'Invalid or expired Bera API key. Get a key at https://bera-api.vercel.app/pricing';
          body = JSON.stringify(d);
        } catch (e) {
          body = JSON.stringify({
            success: false,
            code: 'API_KEY_INVALID',
            error: 'Invalid or expired Bera API key. Get a key at https://bera-api.vercel.app/pricing'
          });
        }
        return res.status(401).send(body);
      }
      if (!r.ok) throw new Error('HTTP ' + r.status);
      res.setHeader('Content-Type', 'application/json');
      res.setHeader('Cache-Control', 'private, no-store');
      return res.status(200).send(text);
    } catch (e) { lastErr = e; await new Promise(r => setTimeout(r, 600 * (attempt + 1))); }
  }
  return res.status(502).json({ success: false, error: 'Bera API unreachable: ' + (lastErr && lastErr.message) });
};
