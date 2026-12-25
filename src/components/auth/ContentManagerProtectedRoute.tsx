import React, { useEffect, useState } from 'react'
import { Navigate, Outlet, useLocation } from 'react-router-dom'
import { useAuth } from '@/contexts/AuthContext'
import { fetchContentManagerProfile, ContentManagerProfile } from '@/lib/contentManagerService'
import { ContentManagerProvider } from '@/contexts/ContentManagerContext'

export const ContentManagerProtectedRoute: React.FC = () => {
  const { user, isLoading, logout } = useAuth()
  const location = useLocation()
  const [profile, setProfile] = useState<ContentManagerProfile | null>(null)
  const [checked, setChecked] = useState(false)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let active = true
    if (!user?.id) {
      setProfile(null)
      setChecked(false)
      return
    }

    setChecked(false)
    fetchContentManagerProfile().then((res) => {
      if (!active) return
      if (res.success && res.data && res.data.role === 'CONTENT_MANAGER') {
        setProfile(res.data)
      } else {
        setProfile(null)
      }
      setChecked(true)
    })

    return () => {
      active = false
    }
  }, [user?.id, user?.role, attempt])

  if (isLoading || (user && !checked)) {
    return (
      <div className="min-h-screen bg-[#000000] text-slate-300 flex flex-col items-center justify-center gap-3 text-sm">
        <div className="w-5 h-5 border-2 border-[#ED2A2B] border-t-transparent rounded-full animate-spin" />
        <span>Verifying Content Manager permissions…</span>
      </div>
    )
  }

  if (!user) {
    return <Navigate to="/login" replace state={{ from: { pathname: location.pathname } }} />
  }

  if (!profile) {
    // Route non-content managers / revoked users strictly away from /content-manager
    if (user.role === 'SUPERADMIN') return <Navigate to="/super-admin/dashboard" replace />
    if (user.role === 'CAMPUS_MANAGER' || user.role === 'ADMIN') return <Navigate to="/campus/dashboard" replace />
    if (user.role === 'MENTOR') return <Navigate to="/mentor" replace />
    if (user.role === 'CONTENT_MANAGER') {
      // /dashboard sends content managers back here, so redirecting would loop forever
      return (
        <div
          role="alert"
          className="min-h-screen bg-[#000000] text-slate-300 flex flex-col items-center justify-center gap-4 px-6 text-center text-sm"
        >
          <h1 className="text-lg font-semibold text-white">We couldn't verify your Content Manager access</h1>
          <p className="max-w-md">
            Try again in a moment. If this keeps happening, ask a Super Admin to check that your access is still active.
          </p>
          <div className="flex gap-3">
            <button
              type="button"
              onClick={() => setAttempt((n) => n + 1)}
              className="px-4 py-2 rounded-lg bg-[#ED2A2B] text-white font-medium hover:opacity-90"
            >
              Try again
            </button>
            <button
              type="button"
              onClick={() => logout()}
              className="px-4 py-2 rounded-lg border border-slate-600 font-medium hover:bg-slate-900"
            >
              Sign out
            </button>
          </div>
        </div>
      )
    }
    return <Navigate to="/dashboard" replace />
  }

  return (
    <ContentManagerProvider initialProfile={profile}>
      <Outlet />
    </ContentManagerProvider>
  )
}
