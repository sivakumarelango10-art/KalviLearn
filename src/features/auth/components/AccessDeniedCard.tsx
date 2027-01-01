import React from 'react'
import { ShieldAlert, ArrowLeft, UserX, AlertTriangle, RefreshCw } from 'lucide-react'
import { Card } from '@/components/ui/Card'
import { BrandLogo } from '@/components/common/BrandLogo'
import { Button } from '@/components/ui/Button'

interface AccessDeniedCardProps {
  deniedEmail?: string | null
  reason?: 'ACCOUNT_NOT_REGISTERED' | 'ACCOUNT_INACTIVE' | 'ERROR' | null
  onTryAgain: () => void
  /** Checks the same account again; offered when the check itself failed. */
  onRetry?: () => void
  isRetrying?: boolean
}

export const AccessDeniedCard: React.FC<AccessDeniedCardProps> = ({
  deniedEmail,
  reason,
  onTryAgain,
  onRetry,
  isRetrying = false,
}) => {
  const isInactive = reason === 'ACCOUNT_INACTIVE'
  const isCheckFailed = reason === 'ERROR'

  return (
    <Card className="w-full max-w-[440px] mx-auto p-8 sm:p-10 bg-white border border-red-200 shadow-card flex flex-col items-center space-y-6 text-center animate-in fade-in zoom-in-95 duration-200">
      {/* Brand Header */}
      <BrandLogo size="md" orientation="vertical" />

      {/* Access Denied Badge & Icon */}
      <div className="space-y-3 pt-2">
        <div className="w-16 h-16 rounded-2xl bg-red-50 text-[#ED2A2B] border border-red-200 flex items-center justify-center mx-auto shadow-sm">
          <ShieldAlert className="w-8 h-8" />
        </div>

        <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-red-100 text-red-700 uppercase tracking-wider">
          <AlertTriangle className="w-3.5 h-3.5" />
          <span>{isCheckFailed ? 'Connection Problem' : isInactive ? 'Block Access' : 'Access Denied'}</span>
        </div>

        <h2 className="text-xl sm:text-2xl font-extrabold text-neutral-900 tracking-tight">
          {isCheckFailed ? 'Could Not Check Your Account' : isInactive ? 'Account Inactive' : 'Account Not Registered'}
        </h2>
      </div>

      {/* Explanation Box */}
      <div className="w-full bg-neutral-50 rounded-xl p-4 border border-neutral-200 text-left space-y-2">
        <div className="flex items-center gap-2 text-xs font-semibold text-neutral-700">
          <UserX className="w-4 h-4 text-red-500 flex-shrink-0" />
          <span className="truncate">
            {deniedEmail || (isCheckFailed ? 'Your account' : isInactive ? 'Suspended account' : 'Unregistered account')}
          </span>
        </div>
        <p className="text-xs text-neutral-500 leading-relaxed">
          {isCheckFailed
            ? 'We could not reach the Sinc Learn database. This does not mean your account has a problem, and your progress is safe.'
            : isInactive
            ? 'This account was found in the Sinc Learn database, but its operational status is currently marked as INACTIVE. Access to the dashboard is blocked.'
            : 'This Google account is authenticated, but it was not found in the official Sinc Learn database.'}
        </p>
      </div>

      <div className="text-[11px] text-neutral-500 leading-relaxed">
        {isCheckFailed ? (
          <span>You are still signed in. Please wait a moment, then try again.</span>
        ) : isInactive ? (
          <span>Please contact your Campus Administrator or Academic Director to reactivate this account.</span>
        ) : (
          <span>
            Only authorized staff, campus managers, content managers, mentors, and registered students with active enrollment are permitted to access the platform.
          </span>
        )}
      </div>

      {/* Action Button */}
      <div className="w-full pt-2 space-y-3">
        {isCheckFailed && onRetry && (
          <Button
            variant="primary"
            size="lg"
            className="w-full justify-center"
            onClick={onRetry}
            disabled={isRetrying}
          >
            <RefreshCw className={`w-4 h-4 mr-2 ${isRetrying ? 'animate-spin' : ''}`} />
            <span>{isRetrying ? 'Checking...' : 'Try Again'}</span>
          </Button>
        )}
        <Button
          variant={isCheckFailed ? 'outline' : 'primary'}
          size="lg"
          className={`w-full justify-center ${isCheckFailed ? '' : 'bg-neutral-900 hover:bg-neutral-800 text-white'}`}
          onClick={onTryAgain}
        >
          <ArrowLeft className="w-4 h-4 mr-2" />
          <span>Sign In With Different Account</span>
        </Button>
      </div>
    </Card>
  )
}
