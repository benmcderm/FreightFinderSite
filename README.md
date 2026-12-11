# FreightFinder.app

Marketing/SEO site for the Freight Finder load board app (iOS + Android).
Static multi-page site: plain HTML pages, a Vite MPA build, and a
dependency-free Node server for Replit Autoscale.

- `index.html` + `*/index.html` — the pages (landing, 5 guides, posting portal, support, privacy, terms).
- `site.config.ts` — SINGLE SOURCE for every brand/domain/store/price string. Pages use `{{TOKEN}}` placeholders (`[A-Z_]+` only). Bump `LASTMOD` when content changes.
- `vite.config.ts` — `siteTokens()` plugin substitutes tokens and generates `robots.txt` + `sitemap.xml`. Add new pages to `rollupOptions.input` AND `SITEMAP_PATHS`.
- `public/` — `site.css`, `img/` (screenshots 520px webp, store badges, og-image 1200x630, icon).
- `serve.mjs` — serves `dist/` with directory-index resolution and real 404s (no SPA fallback).

Build: `PORT=5000 BASE_PATH=/ npm run build` (both env vars are required). Preview: `PORT=5000 node serve.mjs`.
Deploy: push to GitHub → pull in the Replit workspace → Publish (see `.replit`).

Screenshots were taken from the iOS simulator (iPhone 16 Pro) with Premium forced on; regenerate with
`magick shot.png -resize 520x -quality 82 public/img/NN-name.webp`.

## Broker portal

The /post-a-load/ page reads CSV and XLSX files in the browser. The templates in public/ use the same schema. The city list in public/places-2026.json contains US Census Gazetteer 2026 place coordinates and common city aliases. Locations represent city centers, not dock addresses.

The website uses Firebase web configuration only. Keep administrative credentials off this site. The matching database.rules.json is managed in ffscratch. Direct load keys use the direct- prefix and must be excluded from scraper cleanup.

1. Sign in using the verified account configured privately under brokerReviewEmail. Open My loads, then Company reviews.
2. Verify the company and dispatch number independently. Review the pending freight before approving the company. Approval applies to that account. Contact the broker to let them know the decision. No automatic approval email is sent.
3. The broker confirms publication in My loads and can publish new shipments directly. Mark covered removes an active listing. Pause posting closes the company's live listings and blocks publication.
4. Check aggregate counts under analytics/daily for broker_portal_view, broker_file_selected, broker_file_error, broker_file_review, broker_file_pending, broker_file_published, broker_single_review, broker_single_pending, broker_single_published and broker_covered. Publication events count actions, including edits.

Use npm test for the portal and template tests. For integration tests run a disposable Realtime Database emulator on 127.0.0.1 port 9299, then BROKER_RULES=/path/to/ffscratch/database.rules.json npm run test:rules. This resets only the demo database. For manual QA also start the Authentication emulator at 127.0.0.1 port 9298 and run PORT=5197 BASE_PATH=/ VITE_BROKER_EMULATORS=1 npm run dev. The production build always uses the live project.
