// Same-origin proxy to Bera API with retries — fixes intermittent
// "Failed to fetch" on mobile browsers (CORS/cold-start/network drops).
const API = 'https://bera-api.vercel.app';
const ALLOWED = /^\/api\/movies\/(search|home|top10|detail|trending|discover|list|series|suggest)(\?|$)/;
module.exports = async (req, res) => {
  const path = String(req.query.path || '');
  if (!ALLOWED.test(path)) return res.status(400).json({ success: false, error: 'Path not allowed' });
  let lastErr;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 20000);
      const r = await fetch(API + path, { signal: ctrl.signal, headers: { accept: 'application/json' } });
      clearTimeout(t);
      const text = await r.text();
      if (!r.ok) throw new Error('HTTP ' + r.status);
      res.setHeader('Content-Type', 'application/json');
      res.setHeader('Cache-Control', 'public, s-maxage=60, stale-while-revalidate=300');
      return res.status(200).send(text);
    } catch (e) { lastErr = e; await new Promise(r => setTimeout(r, 600 * (attempt + 1))); }
  }
  return res.status(502).json({ success: false, error: 'Bera API unreachable: ' + (lastErr && lastErr.message) });
};
