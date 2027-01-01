import { type FC } from 'react'
import { Link } from 'react-router-dom'
import { SINC, SITE } from '@/config/site'

const LINKS = [
  { to: '/about', label: `About ${SITE.name}` },
  { to: '/privacy-policy', label: 'Privacy Policy' },
  { to: '/terms-and-conditions', label: 'Terms & Conditions' },
  { to: '/login', label: 'Log in' },
]

const linkClass =
  'hover:text-neutral-900 underline-offset-2 hover:underline rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900'

/** Footer for pages that are visible without signing in. */
export const PublicFooter: FC = () => (
  <footer className="border-t border-neutral-200/80 bg-white px-4 sm:px-8 py-8 text-xs sm:text-sm text-neutral-600">
    <div className="max-w-5xl mx-auto flex flex-col sm:flex-row sm:justify-between gap-6">
      <div className="space-y-1.5">
        <p className="font-semibold text-neutral-900">{SITE.name}</p>
        <p>
          A Product of{' '}
          <a href={SINC.url} target="_blank" rel="noopener" className={`font-semibold text-neutral-900 ${linkClass}`}>
            {SINC.name}
          </a>
        </p>
        <p>
          Developed with{' '}
          <span role="img" aria-label="love">
            ❤️
          </span>{' '}
          by the SINC Team
        </p>
      </div>

      <nav aria-label="Footer">
        <ul className="grid grid-cols-2 gap-x-8 gap-y-2">
          {LINKS.map(({ to, label }) => (
            <li key={to}>
              <Link to={to} className={linkClass}>
                {label}
              </Link>
            </li>
          ))}
        </ul>
      </nav>

      <address className="not-italic space-y-1.5">
        <p>
          <a href={`mailto:${SINC.email}`} className={linkClass}>
            {SINC.email}
          </a>
        </p>
        <p>
          <a href={SINC.url} target="_blank" rel="noopener" className={linkClass}>
            sincommunity.in
          </a>
        </p>
      </address>
    </div>
    <p className="max-w-5xl mx-auto mt-6 text-xs text-neutral-500">{SINC.copyright}</p>
  </footer>
)
