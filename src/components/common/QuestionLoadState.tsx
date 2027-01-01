import React from 'react'

/** Shown in place of a question while it loads, or when it could not be loaded. */
export const QuestionLoadState: React.FC<{ status: 'loading' | 'unavailable'; onRetry: () => void }> = ({ status, onRetry }) => {
  if (status === 'loading') {
    return (
      <div role="status" aria-label="Loading question" className="min-h-[75vh] w-full flex items-center justify-center bg-neutral-900">
        <div className="w-8 h-8 border-2 border-neutral-600 border-t-white rounded-full animate-spin" />
      </div>
    )
  }
  return (
    <div role="alert" className="min-h-[75vh] w-full flex flex-col items-center justify-center gap-4 p-4 bg-neutral-900 text-center">
      <p className="text-sm text-neutral-300">This question could not be loaded. Check your connection and try again.</p>
      <button
        type="button"
        onClick={onRetry}
        className="px-4 py-2 rounded-xl bg-white text-neutral-900 text-xs font-semibold hover:bg-neutral-200 transition-colors"
      >
        Try again
      </button>
    </div>
  )
}
