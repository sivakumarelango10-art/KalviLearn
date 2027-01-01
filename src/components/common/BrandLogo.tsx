import { type FC } from 'react'
import { cn } from '@/lib/utils'

interface BrandLogoProps {
  className?: string
  iconClassName?: string
  textClassName?: string
  size?: 'sm' | 'md' | 'lg' | 'xl'
  orientation?: 'horizontal' | 'vertical'
  showWordmark?: boolean
}

/**
 * Official Sinc Learn Brand Logo Component
 *
 * Mark: three figures joined in a red swirl (public/sinc-logo.webp)
 * Wordmark: "Sinc" (Red #ED2A2B) + "Learn" (Black #111827)
 */
export const BrandLogo: FC<BrandLogoProps> = ({
  className,
  iconClassName,
  textClassName,
  size = 'lg',
  orientation = 'vertical',
  showWordmark = true,
}) => {
  const sizeStyles = {
    sm: {
      icon: 'w-8 h-8',
      text: 'text-lg',
      gap: orientation === 'vertical' ? 'gap-2' : 'gap-2.5',
    },
    md: {
      icon: 'w-11 h-11',
      text: 'text-xl',
      gap: orientation === 'vertical' ? 'gap-2.5' : 'gap-3',
    },
    lg: {
      icon: 'w-14 h-14',
      text: 'text-2xl',
      gap: orientation === 'vertical' ? 'gap-3' : 'gap-3.5',
    },
    xl: {
      icon: 'w-20 h-20',
      text: 'text-3xl',
      gap: orientation === 'vertical' ? 'gap-3.5' : 'gap-4',
    },
  }

  const currentSize = sizeStyles[size]

  return (
    <div
      className={cn(
        'inline-flex items-center select-none',
        orientation === 'vertical' ? 'flex-col justify-center text-center' : 'flex-row justify-center',
        currentSize.gap,
        className
      )}
      aria-label="Sinc Learn"
      role="img"
    >
      <img
        src="/sinc-logo.webp"
        alt=""
        width={160}
        height={160}
        className={cn('flex-shrink-0 object-contain', currentSize.icon, iconClassName)}
      />

      {/* Brand Wordmark: Sinc (Red) + Learn (Black) */}
      {showWordmark && (
        <span
          className={cn(
            'font-bold tracking-tight inline-flex items-center',
            currentSize.text,
            textClassName
          )}
        >
          <span className="text-[#ED2A2B]">Sinc</span>
          <span className="text-neutral-900 ml-1.5 font-semibold">Learn</span>
        </span>
      )}
    </div>
  )
}
