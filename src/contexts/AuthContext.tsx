import React, { createContext, useContext, useState, useEffect, useCallback, useMemo } from 'react'
import type { Session } from '@supabase/supabase-js'
import { supabase, signInWithGoogle } from '@/lib/supabase'
import { verifyUserInDatabase, signOutUser, DbUser } from '@/lib/authService'
import { clearAllUserCaches } from '@/lib/cacheRegistry'
import { fetchUserProgressFromCloud, subscribeToStudentCloudProgress } from '@/lib/cloudSync'
import { hydrateStateFromCloud, resetUserState, claimStateForUser, getActiveUserId } from '@/lib/progress'

interface AuthContextType {
  user: DbUser | null
  isLoading: boolean
  accessDenied: boolean
  deniedEmail: string | null
  deniedReason: 'ACCOUNT_NOT_REGISTERED' | 'ACCOUNT_INACTIVE' | 'ERROR' | null
  isMentor: boolean
  isStudent: boolean
  isCampusManager: boolean
  isContentManager: boolean
  clearAccessDenied: () => void
  retryVerification: () => Promise<void>
  loginWithGoogle: () => Promise<any>
  loginWithEmail: (email: string) => Promise<{ success: boolean; user?: DbUser; error?: string }>
  logout: () => Promise<void>
}

const AuthContext = createContext<AuthContextType | undefined>(undefined)

const LOCAL_USER_KEY = 'kalvi_active_user'

async function syncUserData(userId: string) {
  // Never merge another account's cached progress into this user's state.
  claimStateForUser(userId)
  try {
    // Fetch full progress, solved problems, best code, and submissions from Supabase
    const cloudState = await fetchUserProgressFromCloud(userId)
    // Ignore stale responses: the user may have logged out or switched accounts while this was in flight.
    if (getActiveUserId() !== userId) return
    // null = the database could not be read. Keep what is on this device instead of showing an empty account.
    if (!cloudState) return
    if (cloudState.solvedSlugs.length > 0 || Object.keys(cloudState.progress).length > 0) {
      hydrateStateFromCloud(cloudState)
    } else {
      // Zero progress in database: reset local state so student starts 100% fresh
      resetUserState({ keepOwner: true })
    }
  } catch (err) {
    console.warn('Cross-device cloud synchronization error:', err)
  }
}

/** The user this browser last verified, if it is the same account as the current session. */
function getPreviouslyVerifiedUser(email: string): DbUser | null {
  try {
    const saved: DbUser | null = JSON.parse(localStorage.getItem(LOCAL_USER_KEY) || 'null')
    return saved?.id && saved.email?.toLowerCase() === email.toLowerCase() ? saved : null
  } catch {
    return null
  }
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<DbUser | null>(() => {
    try {
      const saved = localStorage.getItem(LOCAL_USER_KEY)
      return saved ? JSON.parse(saved) : null
    } catch {
      return null
    }
  })
  // Zero-delay initial state: false unless actively handling OAuth callback tokens
  const [isLoading, setIsLoading] = useState<boolean>(() => {
    try {
      if (typeof window !== 'undefined') {
        const hash = window.location.hash
        const search = window.location.search
        if (hash.includes('access_token=') || hash.includes('error=') || search.includes('code=')) {
          return true
        }
      }
      return false
    } catch {
      return false
    }
  })
  const [accessDenied, setAccessDenied] = useState<boolean>(false)
  const [deniedEmail, setDeniedEmail] = useState<string | null>(null)
  const [deniedReason, setDeniedReason] = useState<'ACCOUNT_NOT_REGISTERED' | 'ACCOUNT_INACTIVE' | 'ERROR' | null>(null)

  /** Checks a signed-in session against the users table and applies the result. */
  const verifySession = useCallback(async (session: Session, isActive: () => boolean = () => true) => {
    const email = session.user.email
    if (!email) return
    const result = await verifyUserInDatabase({
      email,
      authUid: session.user.id,
      accessToken: session.access_token,
    })
    if (!isActive()) return

    if (result.allowed && result.user) {
      const googleName = session.user.user_metadata?.full_name || session.user.user_metadata?.name
      const resolvedUser: DbUser = {
        ...result.user,
        name: result.user.name || googleName || undefined,
      }
      setUser(resolvedUser)
      setAccessDenied(false)
      setDeniedEmail(null)
      setDeniedReason(null)
      localStorage.setItem(LOCAL_USER_KEY, JSON.stringify(resolvedUser))
      syncUserData(resolvedUser.id).catch(console.warn)
      return
    }

    if (result.reason === 'ERROR') {
      // The database could not be reached, so nothing is known about the account: keep the session and local progress.
      // Someone already verified on this browser carries on (the API and RLS still check every request).
      const knownUser = getPreviouslyVerifiedUser(email)
      setUser(knownUser)
      setAccessDenied(!knownUser)
      setDeniedEmail(knownUser ? null : email)
      setDeniedReason(knownUser ? null : 'ERROR')
      return
    }

    // Access Denied: User not registered or inactive in database
    console.warn(`User ${email} rejected: ${result.reason || 'Account not registered'}`)
    await signOutUser()
    setUser(null)
    setAccessDenied(true)
    setDeniedEmail(email)
    setDeniedReason(result.reason || 'ACCOUNT_NOT_REGISTERED')
    localStorage.removeItem(LOCAL_USER_KEY)
    resetUserState()
  }, [])

  // Verify and sync session
  useEffect(() => {
    let isMounted = true

    async function checkCurrentSession() {
      try {
        // Supabase getSession waits for persisted-session restoration. Do not race it
        // against a short timeout: a slow browser/storage restore is not a signed-out state.
        const { data: { session }, error: sessionError } = await supabase.auth.getSession()
        if (sessionError) throw sessionError

        if (!session?.user?.email) {
          // If Supabase session is absent, purge any stored cached active user to prevent unauthenticated bypass
          if (isMounted) {
            if (!import.meta.env.PROD) {
              const saved = localStorage.getItem(LOCAL_USER_KEY)
              if (saved) {
                try {
                  const u = JSON.parse(saved)
                  if (u && u.id && u.email) {
                    setUser(u)
                    setIsLoading(false)
                    return
                  }
                } catch {
                  // Fall through to removal
                }
              }
            }
            localStorage.removeItem(LOCAL_USER_KEY)
            setUser(null)
            setIsLoading(false)
          }
          return
        }

        await verifySession(session, () => isMounted)
      } catch (err) {
        console.error('Session verification error:', err)
      } finally {
        if (isMounted) setIsLoading(false)
      }
    }

    checkCurrentSession()

    // Listen to OAuth state changes
    const { data: { subscription } } = supabase.auth.onAuthStateChange(
      async (event, session) => {
        if (event === 'SIGNED_OUT') {
          clearAllUserCaches()
          setUser(null)
          localStorage.removeItem(LOCAL_USER_KEY)
          resetUserState()
          setIsLoading(false)
          return
        }

        if (event === 'SIGNED_IN' || event === 'USER_UPDATED' || (event === 'INITIAL_SESSION' && session?.user?.email)) {
          if (!session?.user?.email) return

          setIsLoading(true)
          await verifySession(session)
          setIsLoading(false)
        }
      }
    )

    return () => {
      isMounted = false
      subscription.unsubscribe()
    }
  }, [verifySession])

  // Real-time synchronization for student progress and submissions across devices
  useEffect(() => {
    if (!user?.id || user.role !== 'STUDENT') return

    const unsubscribe = subscribeToStudentCloudProgress(user.id, () => {
      syncUserData(user.id).catch(console.warn)
    })

    return () => {
      unsubscribe()
    }
  }, [user?.id, user?.role])

  const clearAccessDenied = useCallback(() => {
    setAccessDenied(false)
    setDeniedEmail(null)
    setDeniedReason(null)
  }, [])

  const retryVerification = useCallback(async () => {
    setIsLoading(true)
    try {
      const { data: { session } } = await supabase.auth.getSession()
      if (session?.user?.email) await verifySession(session)
      else clearAccessDenied()
    } catch (err) {
      console.error('Session verification error:', err)
    } finally {
      setIsLoading(false)
    }
  }, [clearAccessDenied, verifySession])

  const loginWithGoogle = useCallback(async () => {
    clearAccessDenied()
    return await signInWithGoogle()
  }, [clearAccessDenied])

  const loginWithEmail = useCallback(async (email: string) => {
    // In production, authentication must require cryptographic proof via Google OAuth
    if (import.meta.env.PROD) {
      console.warn('Direct passwordless loginWithEmail is disabled in production. Use Google OAuth.')
      return { success: false, error: 'Passwordless login is disabled in production. Please sign in with Google.' }
    }
    setIsLoading(true)
    clearAccessDenied()
    try {
      const result = await verifyUserInDatabase(email)
      if (result.allowed && result.user) {
        setUser(result.user)
        localStorage.setItem(LOCAL_USER_KEY, JSON.stringify(result.user))
        syncUserData(result.user.id).catch(console.warn)
        return { success: true, user: result.user }
      } else {
        setAccessDenied(true)
        setDeniedEmail(email)
        setDeniedReason(result.reason || 'ACCOUNT_NOT_REGISTERED')
        return { success: false, error: result.reason || 'Account not registered' }
      }
    } finally {
      setIsLoading(false)
    }
  }, [clearAccessDenied])

  const logout = useCallback(async () => {
    await signOutUser()
    setUser(null)
    clearAccessDenied()
    resetUserState()
  }, [clearAccessDenied])

  const contextValue = useMemo(() => ({
    user,
    isLoading,
    accessDenied,
    deniedEmail,
    deniedReason,
    isMentor: user?.role === 'MENTOR',
    isStudent: user?.role === 'STUDENT',
    isCampusManager: user?.role === 'CAMPUS_MANAGER' || user?.role === 'ADMIN',
    isContentManager: user?.role === 'CONTENT_MANAGER',
    clearAccessDenied: clearAccessDenied,
    retryVerification,
    loginWithGoogle,
    loginWithEmail,
    logout,
  }), [
    user,
    isLoading,
    accessDenied,
    deniedEmail,
    deniedReason,
    clearAccessDenied,
    retryVerification,
    loginWithGoogle,
    loginWithEmail,
    logout,
  ])

  return (
    <AuthContext.Provider value={contextValue}>
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth() {
  const context = useContext(AuthContext)
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider')
  }
  return context
}
