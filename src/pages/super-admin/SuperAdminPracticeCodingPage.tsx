import React, { useCallback, useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { AlertTriangle, ArrowLeft, ArrowRight, CheckCircle2, Edit2, Search, Terminal, Trophy, X } from 'lucide-react'
import { fetchBelts, updateBelt, type AdminBelt } from '@/lib/superAdminService'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'

const SuperAdminQuestionsPage = React.lazy(() =>
  import('./SuperAdminQuestionsPage').then((m) => ({ default: m.SuperAdminQuestionsPage }))
)

const ROUTE = '/super-admin/content/practice-coding'

/** Manages the questions students practice belt by belt. The Learn topics are managed under Learn Coding. */
export const SuperAdminPracticeCodingPage: React.FC = () => {
  useDocumentTitle('Practice Coding')
  const [searchParams] = useSearchParams()
  const selectedOrder = searchParams.get('belt')
  const [belts, setBelts] = useState<AdminBelt[] | null>(null)
  const [searchQuery, setSearchQuery] = useState('')
  const [editingBelt, setEditingBelt] = useState<AdminBelt | null>(null)
  const [beltForm, setBeltForm] = useState({ title: '', description: '', color: '#EAB308' })
  const [successMessage, setSuccessMessage] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const loadBelts = useCallback(async () => {
    const res = await fetchBelts({ forceRefresh: true })
    if (res.success && res.data?.belts) {
      setBelts(res.data.belts)
      setError(null)
    } else {
      setError(res.error || 'The belts could not be loaded.')
    }
  }, [])

  // Also runs on the way back from a belt, so the counts include what was just changed there.
  useEffect(() => {
    loadBelts()
  }, [loadBelts, selectedOrder])

  const handleOpenEditBelt = (belt: AdminBelt) => {
    setEditingBelt(belt)
    setBeltForm({ title: belt.title, description: belt.description, color: belt.color })
  }

  const handleSaveBelt = async () => {
    if (!editingBelt || !beltForm.title.trim()) return
    const res = await updateBelt({
      id: editingBelt.id,
      title: beltForm.title.trim(),
      description: beltForm.description.trim(),
      color: beltForm.color,
    })
    setEditingBelt(null)
    if (!res.success) {
      setError(res.error || 'Failed to update belt.')
      return
    }
    setSuccessMessage(`${editingBelt.name} updated.`)
    await loadBelts()
  }

  const errorNotice = error && (
    <div role="alert" className="p-3.5 bg-red-950/60 border border-red-800/80 rounded-xl text-red-200 text-xs flex items-center justify-between">
      <div className="flex items-center gap-2">
        <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />
        <span>{error}</span>
      </div>
      <button type="button" onClick={loadBelts} className="font-semibold underline">
        Try again
      </button>
    </div>
  )

  const selectedBelt = belts?.find((b) => String(b.order) === selectedOrder)
  if (selectedBelt) {
    return (
      <div className="min-h-screen bg-[#0a0a0a] text-white p-6 sm:p-8 space-y-6 select-none">
        <React.Suspense fallback={<p className="p-16 text-center text-xs text-neutral-400">Loading questions...</p>}>
          <SuperAdminQuestionsPage
            key={selectedBelt.order}
            questionMode="practice"
            initialBelt={selectedBelt.order}
            availableBelts={belts!}
            backRoute={ROUTE}
            backLabel="Back to Practice Coding"
            customTitle={`${selectedBelt.name}: ${selectedBelt.title}`}
            customDescription={selectedBelt.description}
          />
        </React.Suspense>
      </div>
    )
  }

  const query = searchQuery.toLowerCase().trim()
  const shownBelts = (belts || []).filter((b) => `${b.name} ${b.title} ${b.description}`.toLowerCase().includes(query))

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
            <span className="text-red-400 font-semibold">Practice Coding</span>
          </nav>
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-red-500/10 border border-red-500/20 text-red-400">
              <Terminal className="w-6 h-6" />
            </div>
            <div>
              <h1 className="text-2xl font-extrabold text-white">Practice Coding</h1>
              <p className="text-xs sm:text-sm text-neutral-400 mt-0.5">
                The questions students practice belt by belt. Select a belt to manage its questions.
              </p>
            </div>
          </div>
        </div>

        <div className="relative w-full sm:w-80">
          <Search aria-hidden="true" className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            id="practice-coding-search"
            name="practice-coding-search"
            type="search"
            aria-label="Search belts"
            placeholder="Search belts..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pl-9 pr-4 py-2 bg-neutral-950 border border-neutral-800 rounded-lg text-xs text-white placeholder-neutral-500 focus:outline-none focus:border-red-500"
          />
        </div>
      </div>

      {errorNotice}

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

      {!belts && !error && <p className="text-xs text-neutral-400">Loading belts...</p>}
      {belts && shownBelts.length === 0 && <p className="text-xs text-neutral-400">No belts match your search.</p>}

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        {shownBelts.map((belt) => (
          <div
            key={belt.id}
            data-practice-belt={belt.order}
            className="bg-neutral-900/90 border border-neutral-800 rounded-2xl p-5 flex flex-col justify-between gap-4"
          >
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="w-4 h-4 rounded-full border border-white/20 shrink-0" style={{ backgroundColor: belt.color }} />
                  <h2 className="text-base font-bold text-white truncate">
                    {belt.name}: {belt.title}
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => handleOpenEditBelt(belt)}
                  aria-label={`Edit ${belt.name} details`}
                  className="p-1.5 rounded-lg bg-neutral-800 hover:bg-neutral-700 text-neutral-400 hover:text-white transition-colors shrink-0"
                >
                  <Edit2 className="w-3.5 h-3.5" />
                </button>
              </div>
              <p className="text-xs text-neutral-300 leading-relaxed">{belt.description}</p>
              <p className="text-xs text-neutral-400">
                {[
                  `${belt.problemCount} questions`,
                  `${belt.publishedCount} published`,
                  belt.draftCount > 0 && `${belt.draftCount} draft`,
                  !!belt.pendingReviewCount && `${belt.pendingReviewCount} in review`,
                  !!belt.archivedCount && `${belt.archivedCount} archived`,
                ]
                  .filter(Boolean)
                  .join(' • ')}
              </p>
            </div>
            <Link
              to={`${ROUTE}?belt=${belt.order}`}
              className="self-start flex items-center gap-1.5 px-3 py-2 rounded-lg bg-neutral-800 hover:bg-neutral-700 text-white text-xs font-semibold transition-colors"
            >
              <span>Manage questions</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>
        ))}
      </div>

      {editingBelt && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-[#121212] border border-neutral-800 rounded-2xl w-full max-w-md p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between pb-3 border-b border-neutral-800">
              <h3 className="text-base font-bold text-white flex items-center gap-2">
                <Trophy className="w-5 h-5 text-amber-400" />
                <span>Edit {editingBelt.name} Details</span>
              </h3>
              <button
                onClick={() => setEditingBelt(null)}
                className="text-neutral-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label className="block text-neutral-300 font-semibold mb-1">Belt Title *</label>
                <input
                  type="text"
                  placeholder="e.g. Yellow Belt"
                  value={beltForm.title}
                  onChange={(e) => setBeltForm({ ...beltForm, title: e.target.value })}
                  className="w-full px-3 py-2 bg-neutral-950 border border-neutral-800 rounded-lg text-white focus:outline-none focus:border-amber-500"
                />
              </div>

              <div>
                <label className="block text-neutral-300 font-semibold mb-1">Accent Color Hex</label>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    value={beltForm.color}
                    onChange={(e) => setBeltForm({ ...beltForm, color: e.target.value })}
                    className="w-8 h-8 rounded border border-neutral-700 bg-neutral-900 cursor-pointer"
                  />
                  <input
                    type="text"
                    value={beltForm.color}
                    onChange={(e) => setBeltForm({ ...beltForm, color: e.target.value })}
                    className="flex-1 px-3 py-2 bg-neutral-950 border border-neutral-800 rounded-lg text-white font-mono uppercase focus:outline-none focus:border-amber-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-neutral-300 font-semibold mb-1">Description</label>
                <textarea
                  rows={3}
                  value={beltForm.description}
                  onChange={(e) => setBeltForm({ ...beltForm, description: e.target.value })}
                  className="w-full px-3 py-2 bg-neutral-950 border border-neutral-800 rounded-lg text-white focus:outline-none focus:border-amber-500"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-neutral-800">
              <button
                onClick={() => setEditingBelt(null)}
                className="px-4 py-2 rounded-lg bg-neutral-800 hover:bg-neutral-700 text-xs font-semibold text-neutral-300"
              >
                Cancel
              </button>
              <button
                onClick={handleSaveBelt}
                className="px-4 py-2 rounded-lg bg-amber-600 hover:bg-amber-500 text-xs font-semibold text-white shadow-md shadow-amber-900/30"
              >
                Save Belt Details
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
