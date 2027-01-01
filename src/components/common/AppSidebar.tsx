import React from 'react'
import { Link, useLocation } from 'react-router-dom'
import {
  LayoutDashboard,
  BookOpen,
  Code2,
  RotateCcw,
  User,
  LogOut,
  ShieldCheck,
} from 'lucide-react'
import { BrandLogo } from './BrandLogo'
import { SincAttribution } from './SincAttribution'
import { cn } from '@/lib/utils'
import { useAuth } from '@/contexts/AuthContext'

interface AppSidebarProps {
  className?: string
  onCloseMobile?: () => void
}

const NAV_ITEMS = [
  {
    label: 'Dashboard',
    path: '/dashboard',
    icon: LayoutDashboard,
  },
  {
    label: 'Learn',
    path: '/learn',
    icon: BookOpen,
  },
  {
    label: 'Practice',
    path: '/practice',
    icon: Code2,
  },
  {
    label: 'Revise',
    path: '/revise',
    icon: RotateCcw,
  },
  {
    label: 'Profile',
    path: '/profile',
    icon: User,
  },
] as const

export const AppSidebar: React.FC<AppSidebarProps> = ({ className, onCloseMobile }) => {
  const location = useLocation()
  const { user, logout } = useAuth()
  const navItems = NAV_ITEMS

  const isActive = (path: string) => {
    if (path === '/practice') {
      return location.pathname.startsWith('/practice')
    }
    if (path === '/learn') {
      return location.pathname.startsWith('/learn')
    }
    return location.pathname === path
  }

  const initials = user?.name
    ? user.name
        .split(' ')
        .map((p) => p[0])
        .join('')
        .slice(0, 2)
        .toUpperCase()
    : 'SS'

  return (
    <aside
      className={cn(
        'w-64 bg-white border-r border-neutral-200 flex flex-col h-full select-none z-30',
        className
      )}
    >
      {/* Brand Header */}
      <div className="h-16 px-6 flex items-center border-b border-neutral-100">
        <Link to="/dashboard" className="flex items-center gap-2.5">
          <BrandLogo size="sm" orientation="horizontal" />
        </Link>
      </div>

      {/* Navigation Links */}
      <div className="flex-1 py-6 px-3 space-y-1.5 overflow-y-auto">
        {navItems.map((item) => {
          const active = isActive(item.path)
          const Icon = item.icon

          return (
            <Link
              key={item.path}
              to={item.path}
              onClick={onCloseMobile}
              className={cn(
                'flex items-center gap-3.5 px-3.5 py-2.5 rounded-lg text-sm font-medium transition-all duration-200 interactive-tab',
                active
                  ? 'bg-neutral-900 text-white shadow-sm scale-[1.01]'
                  : 'text-neutral-600 hover:text-neutral-900 hover:bg-neutral-100/80 hover:translate-x-1'
              )}
            >
              <Icon className={cn('w-4 h-4 transition-transform duration-200', active ? 'text-white scale-110' : 'text-neutral-500')} />
              <span>{item.label}</span>
              {active && (
                <span className="ml-auto w-1.5 h-1.5 rounded-full bg-[#ED2A2B] shadow-sm animate-pulse-subtle" />
              )}
            </Link>
          )
        })}
      </div>

      {/* Footer User Info & Sign Out */}
      <div className="p-4 border-t border-neutral-100 flex items-center justify-between">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-full bg-red-50 text-[#ED2A2B] font-bold text-xs flex items-center justify-center border border-red-100 flex-shrink-0">
            {initials}
          </div>
          <div className="min-w-0">
            <div className="text-xs font-semibold text-neutral-800 truncate">
              {user?.name || user?.email?.split('@')[0] || 'Sinc Student'}
            </div>
            <div className="text-[10px] text-neutral-400 truncate">
              {user?.email || 'Student Portal'}
            </div>
          </div>
        </div>
        <button
          onClick={() => logout()}
          title="Sign Out"
          className="text-neutral-400 hover:text-neutral-700 p-1.5 rounded-md hover:bg-neutral-100 transition-colors flex-shrink-0"
        >
          <LogOut className="w-4 h-4" />
        </button>
      </div>

      {user?.role === 'MENTOR' && (
        <div className="px-4 pb-3">
          <Link
            to="/mentor"
            className="flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-red-50 text-[#ED2A2B] border border-red-200 text-xs font-bold hover:bg-[#ED2A2B] hover:text-white transition-all shadow-2xs"
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>Back to Mentor Portal →</span>
          </Link>
        </div>
      )}

      <SincAttribution className="px-4 pb-3" />
    </aside>
  )
}
