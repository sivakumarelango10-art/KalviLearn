import React, { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { AlertTriangle, ArrowLeft, CheckCircle2, Code, Search, X } from 'lucide-react'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'
import { findLearnTopic } from '@/lib/learnQuestions'
import { LearnTopicsSection } from './LearnTopicsSection'

const SuperAdminQuestionsPage = React.lazy(() =>
  import('./SuperAdminQuestionsPage').then((m) => ({ default: m.SuperAdminQuestionsPage }))
)

const ROUTE = '/super-admin/content/learn-coding'

/** Manages the topics students see under Learn > Coding. Lessons are managed under Courses, belts under Practice Coding. */
export const SuperAdminLearnCodingPage: React.FC = () => {
  useDocumentTitle('Learn Coding')
  const [searchParams] = useSearchParams()
  const selectedTopic = findLearnTopic(searchParams.get('topic') || '')
  const [searchQuery, setSearchQuery] = useState('')
  const [successMessage, setSuccessMessage] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  if (selectedTopic) {
    return (
      <div className="min-h-screen bg-[#0a0a0a] text-white p-6 sm:p-8 space-y-6 select-none">
        <React.Suspense fallback={<p className="p-16 text-center text-xs text-neutral-400">Loading questions...</p>}>
          <SuperAdminQuestionsPage
            key={selectedTopic.slug}
            questionMode="learn-topic"
            initialTopic={selectedTopic.title}
            backRoute={ROUTE}
            backLabel="Back to Learn Coding"
            customTitle={`Learn Topic: ${selectedTopic.title}`}
            customDescription={`The questions students see under Learn > Coding > ${selectedTopic.title}.`}
          />
        </React.Suspense>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-[#0a0a0a] text-white p-6 sm:p-8 space-y-6 select-none">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-4 border-b border-neutral-800">
        <div>
          <nav aria-label="Breadcrumb" className="flex items-center gap-2 text-xs text-neutral-400 mb-2">
            <Link to="/super-admin/content" className="hover:text-white transition-colors flex items-center gap-1">
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Back to Content Hub</span>
            </Link>
            <span className="text-neutral-600">/</span>
            <span className="text-emerald-400 font-semibold">Learn Coding</span>
          </nav>
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-400">
              <Code className="w-6 h-6" />
            </div>
            <div>
              <h1 className="text-2xl font-extrabold text-white">Learn Coding</h1>
              <p className="text-xs sm:text-sm text-neutral-400 mt-0.5">
                The coding topics and questions students see under Learn &gt; Coding.
              </p>
            </div>
          </div>
        </div>

        <div className="relative w-full sm:w-80">
          <Search aria-hidden="true" className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            id="learn-coding-search"
            name="learn-coding-search"
            type="search"
            aria-label="Search coding topics"
            placeholder="Search coding topics..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pl-9 pr-4 py-2 bg-neutral-950 border border-neutral-800 rounded-lg text-xs text-white placeholder-neutral-500 focus:outline-none focus:border-emerald-500"
          />
        </div>
      </div>

      {error && (
        <div role="alert" className="p-3.5 bg-red-950/60 border border-red-800/80 rounded-xl text-red-200 text-xs flex items-center justify-between">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />
            <span>{error}</span>
          </div>
          <button onClick={() => setError(null)} aria-label="Dismiss" className="text-neutral-400 hover:text-white">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {successMessage && (
        <div role="status" className="p-3.5 bg-emerald-950/60 border border-emerald-800/80 rounded-xl text-emerald-200 text-xs flex items-center justify-between">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>{successMessage}</span>
          </div>
          <button onClick={() => setSuccessMessage(null)} aria-label="Dismiss" className="text-neutral-400 hover:text-white">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      <LearnTopicsSection searchQuery={searchQuery} onSuccess={setSuccessMessage} onError={setError} />
    </div>
  )
}
