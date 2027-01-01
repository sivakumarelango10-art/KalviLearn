/**
 * Runs after `vite build` and turns the single dist/index.html into one HTML file per public URL:
 *   index.html                 "/" (loading screen, login metadata)
 *   <public page>/index.html   metadata, plus the page content where it does not depend on sign-in
 *   app.html                   shell for signed-in areas (noindex)
 *   404.html                   served by Vercel with a real 404 status
 *   sitemap.xml
 */
import fs from 'node:fs'
import path from 'node:path'
import { createElement, type ComponentType } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { StaticRouter } from 'react-router-dom'
import { PUBLIC_PAGES, buildHead, type HeadTag } from '../src/config/seo'
import { SITE } from '../src/config/site'
import { AboutPage } from '../src/pages/AboutPage'
import { PrivacyPolicyPage } from '../src/pages/PrivacyPolicyPage'
import { TermsAndConditionsPage } from '../src/pages/TermsAndConditionsPage'

const DIST = path.resolve('dist')

/** Login is left out: its markup depends on the session, so it keeps the loading screen. */
const STATIC_PAGES: Record<string, ComponentType> = {
  '/about': AboutPage,
  '/privacy-policy': PrivacyPolicyPage,
  '/terms-and-conditions': TermsAndConditionsPage,
}

/** Page chunks, preloaded from the HTML so the browser does not wait for the main bundle to ask for them. */
const PAGE_CHUNKS: Record<string, string> = {
  '/login': 'LoginPage',
  '/about': 'AboutPage',
  '/privacy-policy': 'PrivacyPolicyPage',
  '/terms-and-conditions': 'TermsAndConditionsPage',
}

function preloadTag(url: string): string {
  const chunk = fs.readdirSync(path.join(DIST, 'assets')).find((f) => f.startsWith(`${PAGE_CHUNKS[url]}-`) && f.endsWith('.js'))
  if (!chunk) throw new Error(`[prerender] No built chunk found for ${url}`)
  return `<link rel="modulepreload" crossorigin href="/assets/${chunk}" />`
}

const escapeHtml = (value: string) =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

function renderTag({ tag, attrs, text }: HeadTag): string {
  const attributes = Object.entries(attrs)
    .map(([name, value]) => ` ${name}="${escapeHtml(value)}"`)
    .join('')
  if (tag === 'meta' || tag === 'link') return `<${tag} data-seo${attributes} />`
  return `<${tag} data-seo${attributes}>${tag === 'script' ? text : escapeHtml(text ?? '')}</${tag}>`
}

/** Search console ownership tags. Optional: DNS verification works without them. */
const verificationTags = [
  ['google-site-verification', process.env.GOOGLE_SITE_VERIFICATION],
  ['msvalidate.01', process.env.BING_SITE_VERIFICATION],
]
  .filter(([, token]) => token)
  .map(([name, token]) => `<meta name="${name}" content="${escapeHtml(token!)}" />`)

function replaceBetween(html: string, marker: string, content: string): string {
  const pattern = new RegExp(`<!-- ${marker}:start[^>]*-->[\\s\\S]*?<!-- ${marker}:end -->`)
  if (!pattern.test(html)) throw new Error(`[prerender] Marker "${marker}" is missing from dist/index.html`)
  return html.replace(pattern, () => content)
}

const template = fs.readFileSync(path.join(DIST, 'index.html'), 'utf8')

function write(file: string, head: HeadTag[], { body, extraHead = [] }: { body?: string; extraHead?: string[] } = {}): void {
  let html = replaceBetween(template, 'seo', [...head.map(renderTag), ...extraHead, ...verificationTags].join('\n    '))
  if (body) html = replaceBetween(html, 'app', body)
  const target = path.join(DIST, file)
  fs.mkdirSync(path.dirname(target), { recursive: true })
  fs.writeFileSync(target, html)
}

for (const { path: url } of PUBLIC_PAGES) {
  const Page = STATIC_PAGES[url]
  const body = Page && renderToStaticMarkup(createElement(StaticRouter, { location: url }, createElement(Page)))
  write(`${url.slice(1)}/index.html`, buildHead(url), { body, extraHead: [preloadTag(url)] })
}
write('app.html', buildHead('/app'))
write('404.html', buildHead('/404', { notFound: true }))
write('index.html', buildHead('/'))

const urls = PUBLIC_PAGES.map(
  (page) => `  <url>\n    <loc>${SITE.url}${page.path}</loc>\n    <lastmod>${page.lastModified}</lastmod>\n  </url>`
).join('\n')
fs.writeFileSync(
  path.join(DIST, 'sitemap.xml'),
  `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`
)

console.log(`[prerender] Wrote ${PUBLIC_PAGES.length} public pages, app.html, 404.html and sitemap.xml`)
