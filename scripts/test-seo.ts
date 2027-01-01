/**
 * SEO and branding checks. Run after `vite build` and `npm run build:seo`: it reads the files that would be deployed.
 */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { Window } from 'happy-dom'
import { PRIVATE_SECTIONS, PUBLIC_PAGES, buildHead } from '../src/config/seo'
import { SINC, SITE } from '../src/config/site'

const DIST = path.resolve('dist')
const read = (file: string) => fs.readFileSync(path.join(DIST, file), 'utf8')
const parse = (html: string) => {
  const { document } = new Window({ settings: { disableJavaScriptEvaluation: true } as never })
  document.write(html.replace(/<link[^>]+(stylesheet|modulepreload|preload)[^>]*>/g, '').replace(/<script type="module"[^>]*><\/script>/g, ''))
  return document
}
const attr = (doc: ReturnType<typeof parse>, selector: string, name = 'content') =>
  doc.querySelector(selector)?.getAttribute(name) ?? null

let passed = 0
function test(name: string, run: () => void) {
  run()
  passed++
  console.log(`  ✅ ${name}`)
}

const docs = new Map(PUBLIC_PAGES.map((page) => [page.path, parse(read(`${page.path.slice(1)}/index.html`))]))

test('every public page has one title, description, canonical and complete social tags', () => {
  for (const page of PUBLIC_PAGES) {
    const doc = docs.get(page.path)!
    const url = `${SITE.url}${page.path}`
    assert.equal(doc.querySelectorAll('title').length, 1, `${page.path} title count`)
    assert.equal(doc.querySelectorAll('meta[name="description"]').length, 1, `${page.path} description count`)
    assert.equal(doc.querySelectorAll('link[rel="canonical"]').length, 1, `${page.path} canonical count`)
    assert.equal(attr(doc, 'link[rel="canonical"]', 'href'), url)
    assert.equal(attr(doc, 'meta[property="og:url"]'), url)
    assert.match(attr(doc, 'meta[name="robots"]')!, /^index, follow/)
    for (const name of ['og:title', 'og:description', 'og:image', 'og:image:alt']) {
      assert.ok(attr(doc, `meta[property="${name}"]`), `${page.path} ${name}`)
    }
    assert.equal(attr(doc, 'meta[name="twitter:card"]'), 'summary_large_image')
    assert.ok(page.title.length <= 65, `${page.path} title is ${page.title.length} characters`)
    assert.ok(page.description.length >= 70 && page.description.length <= 165, `${page.path} description is ${page.description.length} characters`)
  }
})

test('titles and descriptions are unique', () => {
  assert.equal(new Set(PUBLIC_PAGES.map((p) => p.title)).size, PUBLIC_PAGES.length)
  assert.equal(new Set(PUBLIC_PAGES.map((p) => p.description)).size, PUBLIC_PAGES.length)
})

test('content pages are prerendered with exactly one h1, the SINC credit and the contact email', () => {
  for (const url of ['/about', '/privacy-policy', '/terms-and-conditions']) {
    const doc = docs.get(url)!
    assert.equal(doc.querySelectorAll('h1').length, 1, `${url} h1 count`)
    assert.ok(doc.querySelectorAll('h2').length >= 5, `${url} h2 count`)
    assert.ok(doc.querySelector(`a[href="${SINC.url}"]`), `${url} SINC link`)
    assert.ok(doc.querySelector(`a[href="mailto:${SINC.email}"]`), `${url} mailto link`)
    for (const image of doc.querySelectorAll('#root img')) {
      assert.ok(image.hasAttribute('alt') && image.hasAttribute('width') && image.hasAttribute('height'), `${url} image attributes`)
    }
  }
})

test('structured data parses, every @id reference resolves and breadcrumbs match the page', () => {
  for (const page of PUBLIC_PAGES) {
    const scripts = docs.get(page.path)!.querySelectorAll('script[type="application/ld+json"]')
    assert.equal(scripts.length, 1, `${page.path} schema blocks`)
    const graph = JSON.parse(scripts[0].textContent!)['@graph'] as Array<Record<string, unknown>>
    const ids = new Set(graph.map((node) => node['@id']))
    JSON.stringify(graph, (_key, value) => {
      if (value && typeof value === 'object' && Object.keys(value).join() === '@id') {
        assert.ok(ids.has(value['@id']), `${page.path} unresolved ${value['@id']}`)
      }
      return value
    })
    const organization = graph.find((node) => node['@type'] === 'Organization')!
    assert.equal(organization.email, SINC.email)
    assert.equal(organization.url, SINC.url)
    const hasVisibleBreadcrumb = Boolean(docs.get(page.path)!.querySelector('nav[aria-label="Breadcrumb"]'))
    assert.equal(graph.some((node) => node['@type'] === 'BreadcrumbList'), hasVisibleBreadcrumb, `${page.path} breadcrumb`)
  }
})

test('signed-in areas and the 404 page are noindex and have no canonical', () => {
  for (const file of ['app.html', '404.html']) {
    const doc = parse(read(file))
    assert.match(attr(doc, 'meta[name="robots"]')!, /noindex/)
    assert.equal(doc.querySelector('link[rel="canonical"]'), null)
  }
  for (const section of PRIVATE_SECTIONS) {
    const tags = buildHead(`/${section}/anything`)
    assert.ok(tags.some((t) => t.attrs.name === 'robots' && t.attrs.content.includes('noindex')), section)
    assert.ok(!tags.some((t) => t.attrs.rel === 'canonical'), section)
  }
})

test('the sitemap lists exactly the public pages and robots.txt points to it', () => {
  const locations = [...read('sitemap.xml').matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1])
  assert.deepEqual(locations, PUBLIC_PAGES.map((page) => `${SITE.url}${page.path}`))
  assert.match(read('robots.txt'), new RegExp(`^Sitemap: ${SITE.url}/sitemap\\.xml$`, 'm'))
})

test('every router path is either public or covered by the vercel.json rewrite and noindex header', () => {
  const routes = fs.readFileSync('src/app/routes/index.tsx', 'utf8')
  const topLevel = new Set([...routes.matchAll(/^ {4}path: '\/([^'/]*)/gm)].map((m) => m[1]))
  const student = routes.slice(routes.indexOf('element: <ProtectedRoute />'), routes.indexOf('element: <MentorProtectedRoute />'))
  for (const match of student.matchAll(/path: '([^'/]+)/g)) if (match[1] !== '/mentor') topLevel.add(match[1])
  topLevel.delete('')
  const publicSections = PUBLIC_PAGES.map((page) => page.path.slice(1))
  assert.deepEqual([...topLevel].filter((s) => !publicSections.includes(s)).sort(), [...PRIVATE_SECTIONS].sort())

  const source = `/:section(${PRIVATE_SECTIONS.join('|')})/:path*`
  const vercel = JSON.parse(fs.readFileSync('vercel.json', 'utf8'))
  assert.ok(vercel.rewrites.some((r: any) => r.source === source && r.destination === '/app.html'), 'rewrite')
  assert.ok(vercel.headers.some((h: any) => h.source === source && h.headers[0].key === 'X-Robots-Tag'), 'header')
})

test('internal links on prerendered pages lead to real pages', () => {
  const known = new Set(['/', ...PUBLIC_PAGES.map((page) => page.path)])
  for (const [url, doc] of docs) {
    for (const link of doc.querySelectorAll('a[href^="/"]')) {
      assert.ok(known.has(link.getAttribute('href')!), `${url} links to ${link.getAttribute('href')}`)
    }
  }
})

test('the previous contact email is gone from source and build output', () => {
  const files = (dir: string): string[] =>
    fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
      entry.isDirectory() ? files(path.join(dir, entry.name)) : /\.(tsx?|html|js|css|txt|xml)$/.test(entry.name) ? [path.join(dir, entry.name)] : []
    )
  for (const file of [...files('src'), ...files('dist')]) {
    assert.ok(!fs.readFileSync(file, 'utf8').includes('codingplatform10'), file)
  }
})

test('the social image is a 1200x630 PNG', () => {
  const png = fs.readFileSync(path.join(DIST, 'og-image.png'))
  assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [1200, 630])
})

console.log(`\n🏁 SEO: ${passed} passed, 0 failed`)
