# BERA MOVIES

Simple movie website powered only by [Bera API](https://bera-api.vercel.app).

Works fully by default on a limited **Test key** (50 requests/day per IP,
revocable in admin) — no pasting needed. The test key lives only as the
server-side Vercel env `BERA_TEST_KEY`; the `api/bera.js` and
`api/stream.js` proxies inject it server-side, so its value never appears
in page source or localStorage. The screen is labelled “Test key ·
50 requests/day” and shows remaining requests when Bera API returns
rate-limit headers; hitting the limit shows an honest 429 message with a
pricing link.

Buyers can paste their own `BERA-XXXXXX` Starter/Yearly key (🔑 Paste key)
for unlimited — it is stored only in their browser (localStorage + a
same-origin cookie so play/download reach the stream proxy), overrides
the Test key, and clearing it returns to the Test key. Direct Bera API
calls with no key still return 401. No key yet? Starter KES 300/month
(unlimited) or Yearly KES 1,000/year at
https://bera-api.vercel.app/pricing.

- Home rows + Top 10
- Search movies & series
- Detail with season/episode picker
- Stream in-browser (quality 360p–1080p) via `/api/stream` Range passthrough
- Download via Bera API through the same proxy

Live: https://bera-movies-web-beras-projects-f0c4bce3.vercel.app
