# BERA MOVIES

Simple movie website powered only by [Bera API](https://bera-api.vercel.app).

Bera API is **key-only**: paste your `BERA-XXXXXX` key once on the site — it is
stored only in your browser's localStorage (never in this code) and sent as the
`x-api-key` header on API requests (via the `api/bera.js` proxy, which forwards
it) and as `?api_key=` on direct play/download URLs. No key yet? Starter
KES 300/month (unlimited) or Yearly KES 1,000/year at
https://bera-api.vercel.app/pricing. Use the “API key” button to change/clear it.

- Home rows + Top 10
- Search movies & series
- Detail with season/episode picker
- Stream in-browser (quality 360p–1080p)
- Download via Bera API

Live: https://bera-movies-web-beras-projects-f0c4bce3.vercel.app
