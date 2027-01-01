import { SINC, SITE } from './site'

/**
 * Page metadata for the whole app. `scripts/prerender.ts` writes it into the built HTML and `lib/documentHead.ts`
 * keeps it correct during client-side navigation, so crawlers and browsers always see the same tags.
 */

export interface PublicPage {
  path: string
  title: string
  description: string
  /** Name shown in breadcrumbs and structured data. */
  name: string
  schemaType: 'WebPage' | 'AboutPage'
  /** True when the page shows a visible breadcrumb, which the structured data then mirrors. */
  breadcrumb?: boolean
  /** Date of the last meaningful content change; used in the sitemap. */
  lastModified: string
}

export const PUBLIC_PAGES: PublicPage[] = [
  {
    path: '/about',
    title: 'Sinc Learn — Online Coding Practice and Courses by SINC',
    description:
      'Learn programming and practise coding problems in Python, Java, C++ and Node.js, with automated test cases and progress tracking. Sinc Learn is a product of SINC.',
    name: 'About Sinc Learn',
    schemaType: 'AboutPage',
    lastModified: '2027-01-01',
  },
  {
    path: '/login',
    title: 'Log In to Sinc Learn — Coding Courses and Practice',
    description:
      'Log in to Sinc Learn with your registered Google account to continue your programming courses, coding practice, streak and saved solutions.',
    name: 'Log in',
    schemaType: 'WebPage',
    lastModified: '2027-01-01',
  },
  {
    path: '/privacy-policy',
    title: 'Privacy Policy — Sinc Learn',
    description:
      'How Sinc Learn collects, uses, stores and protects student account details, code submissions and learning progress, and how to contact SINC about your data.',
    name: 'Privacy Policy',
    schemaType: 'WebPage',
    breadcrumb: true,
    lastModified: '2027-01-01',
  },
  {
    path: '/terms-and-conditions',
    title: 'Terms & Conditions — Sinc Learn',
    description:
      'The terms for using Sinc Learn: account eligibility, academic honesty, code execution limits, intellectual property and termination of access.',
    name: 'Terms & Conditions',
    schemaType: 'WebPage',
    breadcrumb: true,
    lastModified: '2027-01-01',
  },
]

/** First path segment of every signed-in area. These must never be indexed; vercel.json uses the same list. */
export const PRIVATE_SECTIONS = [
  'dashboard',
  'learn',
  'practice',
  'revise',
  'profile',
  'mentor',
  'campus',
  'super-admin',
  'content-manager',
  'student',
  'admin',
  'auth',
]

/** Titles for signed-in pages that do not set their own. */
const PRIVATE_TITLES: Record<string, string> = {
  dashboard: 'Dashboard',
  learn: 'Learn',
  practice: 'Practice',
  revise: 'Revise',
  profile: 'Profile',
  mentor: 'Mentor Portal',
  campus: 'Campus Portal',
  auth: 'Signing In',
}

export interface HeadTag {
  tag: 'title' | 'meta' | 'link' | 'script'
  attrs: Record<string, string>
  text?: string
}

const SOCIAL_IMAGE = {
  url: `${SITE.url}/og-image.png`,
  width: '1200',
  height: '630',
  alt: 'Sinc Learn: learn, practice, code, grow. A product of SINC.',
}

const normalizePath = (pathname: string) => pathname.replace(/\/+$/, '') || '/'

/** Signed-out visitors to `/` are sent to the login page, so both addresses are one page for search engines. */
export function findPublicPage(pathname: string): PublicPage | undefined {
  const path = normalizePath(pathname)
  return PUBLIC_PAGES.find((page) => page.path === (path === '/' ? '/login' : path))
}

function structuredData(page: PublicPage) {
  const url = `${SITE.url}${page.path}`
  const websiteId = `${SITE.url}/#website`
  const appId = `${SITE.url}/#app`
  const isAbout = page.path === '/about'

  const graph: Record<string, unknown>[] = [
    {
      '@type': 'Organization',
      '@id': SINC.schemaId,
      name: SINC.name,
      alternateName: SINC.fullName,
      url: SINC.url,
      email: SINC.email,
    },
    {
      '@type': 'WebSite',
      '@id': websiteId,
      name: SITE.name,
      url: `${SITE.url}/`,
      inLanguage: 'en',
      publisher: { '@id': SINC.schemaId },
    },
    {
      '@type': page.schemaType,
      '@id': `${url}#webpage`,
      url,
      name: page.title,
      description: page.description,
      inLanguage: 'en',
      dateModified: page.lastModified,
      isPartOf: { '@id': websiteId },
      ...(isAbout && { mainEntity: { '@id': appId } }),
      ...(page.breadcrumb && { breadcrumb: { '@id': `${url}#breadcrumb` } }),
    },
  ]

  if (isAbout) {
    graph.push({
      '@type': 'WebApplication',
      '@id': appId,
      name: SITE.name,
      url: `${SITE.url}/`,
      description: page.description,
      image: `${SITE.url}/sinc-logo.png`,
      applicationCategory: 'EducationalApplication',
      operatingSystem: 'Any',
      browserRequirements: 'Requires JavaScript',
      creator: { '@id': SINC.schemaId },
      publisher: { '@id': SINC.schemaId },
    })
  }

  if (page.breadcrumb) {
    graph.push({
      '@type': 'BreadcrumbList',
      '@id': `${url}#breadcrumb`,
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: SITE.name, item: `${SITE.url}/about` },
        { '@type': 'ListItem', position: 2, name: page.name, item: url },
      ],
    })
  }

  return { '@context': 'https://schema.org', '@graph': graph }
}

const title = (text: string): HeadTag => ({ tag: 'title', attrs: {}, text })
const meta = (name: string, content: string): HeadTag => ({ tag: 'meta', attrs: { name, content } })
const property = (name: string, content: string): HeadTag => ({ tag: 'meta', attrs: { property: name, content } })

/** Head tags for a URL. Anything that is not a listed public page is marked noindex and gets no canonical. */
export function buildHead(pathname: string, options: { notFound?: boolean } = {}): HeadTag[] {
  const page = options.notFound ? undefined : findPublicPage(pathname)

  if (!page) {
    const section = normalizePath(pathname).split('/')[1]
    const label = options.notFound ? 'Page Not Found' : PRIVATE_TITLES[section]
    return [title(label ? `${label} — ${SITE.name}` : SITE.name), meta('robots', 'noindex, nofollow')]
  }

  const url = `${SITE.url}${page.path}`
  return [
    title(page.title),
    meta('description', page.description),
    meta('robots', 'index, follow, max-image-preview:large'),
    { tag: 'link', attrs: { rel: 'canonical', href: url } },
    property('og:type', 'website'),
    property('og:site_name', SITE.name),
    property('og:locale', 'en_IN'),
    property('og:title', page.title),
    property('og:description', page.description),
    property('og:url', url),
    property('og:image', SOCIAL_IMAGE.url),
    property('og:image:width', SOCIAL_IMAGE.width),
    property('og:image:height', SOCIAL_IMAGE.height),
    property('og:image:alt', SOCIAL_IMAGE.alt),
    meta('twitter:card', 'summary_large_image'),
    meta('twitter:title', page.title),
    meta('twitter:description', page.description),
    meta('twitter:image', SOCIAL_IMAGE.url),
    meta('twitter:image:alt', SOCIAL_IMAGE.alt),
    {
      tag: 'script',
      attrs: { type: 'application/ld+json' },
      text: JSON.stringify(structuredData(page)).replace(/</g, '\\u003c'),
    },
  ]
}
