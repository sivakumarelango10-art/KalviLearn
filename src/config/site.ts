/**
 * Product and owner details. Every public mention of SINC, the contact email or the site address reads from here.
 */

/** This product. `url` is the canonical origin: no trailing slash. */
export const SITE = {
  name: 'Sinc Learn',
  url: 'https://learn.sincommunity.in',
  tagline: 'Learn. Practice. Code. Grow.',
} as const

/** The organisation that owns and develops the product. */
export const SINC = {
  name: 'SINC',
  fullName: 'Society for Innovation, Network & Collaboration',
  url: 'https://sincommunity.in',
  email: 'contact@sincommunity.in',
  copyright: '© 2027 SINC. All rights reserved.',
  /** The id SINC's own website publishes, so search engines read both sites as one organisation. */
  schemaId: 'https://www.sincommunity.in/#organization',
} as const
