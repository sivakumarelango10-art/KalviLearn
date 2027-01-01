import React, { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, Download, Loader2 } from 'lucide-react'
import { fetchLearnTopics, importLearnTopic, type AdminLearnTopic } from '@/lib/superAdminService'

interface LearnTopicsSectionProps {
  searchQuery: string
  onSuccess: (message: string) => void
  onError: (message: string) => void
}

/** The topics students see under Learn > Coding, with their question counts and the import of the built-in questions. */
export const LearnTopicsSection: React.FC<LearnTopicsSectionProps> = ({ searchQuery, onSuccess, onError }) => {
  const [topics, setTopics] = useState<AdminLearnTopic[] | null>(null)
  const [loadFailed, setLoadFailed] = useState(false)
  /** Title of the topic being imported. */
  const [importing, setImporting] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoadFailed(false)
    const res = await fetchLearnTopics()
    if (res.success && res.data) setTopics(res.data.topics)
    else setLoadFailed(true)
  }, [])

  useEffect(() => {
    load()
  }, [load])

  const waiting = (topics || []).filter((t) => t.notImported > 0)
  const waitingQuestions = waiting.reduce((sum, t) => sum + t.notImported, 0)
  const query = searchQuery.toLowerCase().trim()
  const shownTopics = (topics || []).filter((t) => t.title.toLowerCase().includes(query))

  const handleImport = async (chosen: AdminLearnTopic[]) => {
    let imported = 0
    let problem: string | null = null
    for (const topic of chosen) {
      setImporting(topic.title)
      const res = await importLearnTopic(topic.slug)
      imported += res.data?.imported ?? 0
      if (!res.success) {
        problem = res.error || `${topic.title} could not be imported.`
        break
      }
    }
    setImporting(null)
    await load()
    if (problem) onError(`${problem} ${imported} questions were imported. You can import again to add the rest.`)
    else onSuccess(`${imported} Learn questions imported. You can now manage them here.`)
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2">
        <div>
          <h2 className="text-lg font-bold text-white">Coding Topics</h2>
          {topics && (
            <span className="text-xs text-neutral-400">
              {topics.length} topics • {topics.reduce((sum, t) => sum + t.total + t.notImported, 0)} questions
            </span>
          )}
        </div>
        {waiting.length > 0 && (
          <button
            type="button"
            onClick={() => handleImport(waiting)}
            disabled={importing !== null}
            className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white font-semibold text-xs transition-colors self-start"
          >
            {importing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
            <span>{importing ? `Importing ${importing}...` : `Import all ${waitingQuestions} questions`}</span>
          </button>
        )}
      </div>

      {waiting.length > 0 && (
        <p className="p-3 bg-amber-950/40 border border-amber-800/60 rounded-xl text-amber-200 text-xs">
          {waitingQuestions} questions are still built into the app, so they cannot be edited here. Importing copies them to the
          database as published. Students see the same questions before and after.
        </p>
      )}

      {loadFailed && (
        <div role="alert" className="p-4 bg-red-950/60 border border-red-800/80 rounded-xl text-red-200 text-xs flex items-center justify-between">
          <span>The Learn topics could not be loaded.</span>
          <button type="button" onClick={load} className="font-semibold underline">
            Try again
          </button>
        </div>
      )}
      {!topics && !loadFailed && <p className="text-xs text-neutral-400">Loading topics...</p>}
      {topics && shownTopics.length === 0 && <p className="text-xs text-neutral-400">No Learn topics match your search.</p>}

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        {shownTopics.map((topic) => (
          <div
            key={topic.slug}
            data-learn-topic={topic.slug}
            className="bg-neutral-900/90 border border-neutral-800 rounded-2xl p-5 flex flex-col justify-between gap-4"
          >
            <div>
              <h3 className="text-base font-bold text-white">{topic.title}</h3>
              <p className="text-xs text-neutral-400 mt-1">
                {[
                  `${topic.published} published`,
                  topic.draft > 0 && `${topic.draft} draft`,
                  topic.pendingReview > 0 && `${topic.pendingReview} in review`,
                  topic.archived > 0 && `${topic.archived} archived`,
                  topic.notImported > 0 && `${topic.notImported} not imported`,
                ]
                  .filter(Boolean)
                  .join(' • ')}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Link
                to={`/super-admin/content/learn-coding?topic=${topic.slug}`}
                className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-neutral-800 hover:bg-neutral-700 text-white text-xs font-semibold transition-colors"
              >
                <span>Manage questions</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </Link>
              {topic.notImported > 0 && (
                <button
                  type="button"
                  onClick={() => handleImport([topic])}
                  disabled={importing !== null}
                  aria-label={`Import ${topic.notImported} questions into ${topic.title}`}
                  className="px-3 py-2 rounded-lg border border-emerald-700/60 text-emerald-300 hover:bg-emerald-950/60 disabled:opacity-60 text-xs font-semibold transition-colors"
                >
                  Import {topic.notImported}
                </button>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
