import { type FC } from 'react'
import { SINC } from '@/config/site'
import { cn } from '@/lib/utils'

interface SincAttributionProps {
  /** Words before the SINC link, e.g. "A Product of". */
  label?: string
  tone?: 'light' | 'dark'
  className?: string
}

/** One-line ownership credit linking to the SINC website. */
export const SincAttribution: FC<SincAttributionProps> = ({ label = 'A Product of', tone = 'light', className }) => (
  <p className={cn('text-[11px] text-center', tone === 'dark' ? 'text-slate-400' : 'text-neutral-500', className)}>
    {label}{' '}
    <a
      href={SINC.url}
      target="_blank"
      rel="noopener"
      className={cn(
        'font-semibold transition-colors rounded focus-visible:outline-none focus-visible:ring-2',
        tone === 'dark'
          ? 'text-slate-200 hover:text-white focus-visible:ring-slate-300'
          : 'text-neutral-800 hover:text-[#ED2A2B] focus-visible:ring-neutral-900'
      )}
    >
      {SINC.name}
    </a>
  </p>
)
