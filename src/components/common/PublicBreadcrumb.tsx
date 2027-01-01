import { type FC } from 'react'
import { Link } from 'react-router-dom'
import { SITE } from '@/config/site'

/** Breadcrumb for the legal pages; mirrors the BreadcrumbList in config/seo.ts. */
export const PublicBreadcrumb: FC<{ current: string }> = ({ current }) => (
  <nav aria-label="Breadcrumb" className="mb-4 text-xs text-neutral-500">
    <ol className="flex items-center gap-2">
      <li>
        <Link to="/about" className="font-medium hover:text-neutral-900 transition-colors">
          {SITE.name}
        </Link>
      </li>
      <li aria-hidden="true">/</li>
      <li aria-current="page" className="font-semibold text-neutral-900">
        {current}
      </li>
    </ol>
  </nav>
)
