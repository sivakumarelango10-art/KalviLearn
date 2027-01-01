# Branding and SEO

- **Brand details** (SINC name, website, contact email, canonical domain): `src/config/site.ts`. Change them only there.
- **Page metadata, structured data and the list of public pages**: `src/config/seo.ts`.
- **Build step**: `npm run build:seo` (`scripts/prerender.ts`) writes per-page HTML, `404.html`, `app.html` and `sitemap.xml` into `dist`.
- **Checks**: `npm run test:seo`, after a build.

The canonical origin is `https://learn.sincommunity.in`, where this product is served. `https://sincommunity.in` is SINC's own
website and does not contain these pages, so it must not be used as their canonical.

## Adding a page

- **Public page**: add it to `PUBLIC_PAGES` in `src/config/seo.ts`, and to `PAGE_CHUNKS` (plus `STATIC_PAGES` if its content does
  not depend on sign-in) in `scripts/prerender.ts`.
- **Signed-in area with a new first path segment**: add it to `PRIVATE_SECTIONS` in `src/config/seo.ts` and to both
  `/:section(...)` rules in `vercel.json`. Otherwise Vercel answers it with a 404. `npm run test:seo` checks this.

When page content changes, update that page's `lastModified`.
