import React, { useState, useEffect, useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import { AlertTriangle, ArrowRight, CheckCircle2, Edit2, Trophy, X } from 'lucide-react'
import { type AdminBelt, fetchBelts, updateBelt } from '@/lib/superAdminService'
import { ViewOnlyNote } from './StudentProblemBrowser'

const SuperAdminQuestionsPage = React.lazy(() =>
  import('./SuperAdminQuestionsPage').then((m) => ({ default: m.SuperAdminQuestionsPage }))
)

export const PRACTICE_RECORDS_ROUTE = '/super-admin/content/practice-coding/records'

const RECORDS_NOTE =
  'Published questions and belt details saved here reach students within about a minute. Drafts, archived questions and edits waiting for review stay hidden. Built-in questions can be archived but not deleted.'

/**
 * Editing side of Practice: belt details and the question manager.
 * `scope` is "belt-<n>" or "all" to open the question manager, or empty for the belt list.
 */
export const PracticeQuestionRecords: React.FC<{ scope?: string; searchQuery: string }> = ({ scope, searchQuery }) => {
  const navigate = useNavigate()
  const [belts, setBelts] = useState<AdminBelt[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [successMessage, setSuccessMessage] = useState<string | null>(null)

  // Belt edit modal state
  const [isBeltModalOpen, setIsBeltModalOpen] = useState(false)
  const [editingBelt, setEditingBelt] = useState<AdminBelt | null>(null)
  const [beltForm, setBeltForm] = useState({ title: '', description: '', color: '#EAB308' })

  useEffect(() => {
    let active = true
    fetchBelts()
      .then((res) => {
        if (!active) return
        if (res.success && res.data?.belts) setBelts(res.data.belts)
        else setError(res.error || 'Failed to load belts.')
      })
      .catch((err: any) => active && setError(err?.message || 'Failed to load belts.'))
      .finally(() => active && setIsLoading(false))
    return () => {
      active = false
    }
  }, [])

  // Filtered Belts
  const filteredBelts = useMemo(() => {
    if (!searchQuery.trim()) return belts
    const q = searchQuery.toLowerCase().trim()
    return belts.filter(
      (b) =>
        b.title.toLowerCase().includes(q) ||
        b.name.toLowerCase().includes(q) ||
        b.description.toLowerCase().includes(q)
    )
  }, [belts, searchQuery])

  const handleOpenEditBelt = (b: AdminBelt) => {
    setEditingBelt(b)
    setBeltForm({
      title: b.title,
      description: b.description,
      color: b.color,
    })
    setError(null)
    setIsBeltModalOpen(true)
  }

  const handleSaveBelt = async () => {
    if (!editingBelt) return
    setError(null)
    try {
      const res = await updateBelt({
        id: editingBelt.id,
        title: beltForm.title.trim(),
        description: beltForm.description.trim(),
        color: beltForm.color,
      })
      if (!res.success) throw new Error(res.error)

      setBelts((prev) =>
        prev.map((b) =>
          b.id === editingBelt.id
            ? {
                ...b,
                title: beltForm.title.trim(),
                description: beltForm.description.trim(),
                color: beltForm.color,
              }
            : b
        )
      )
      setSuccessMessage(`${editingBelt.name} updated. Students see the change within about a minute.`)
      setIsBeltModalOpen(false)
    } catch (err: any) {
      setError(err?.message || 'Failed to update belt.')
    }
  }

  if (isLoading) {
    return <p className="p-10 text-center text-sm text-neutral-400">Loading questions...</p>
  }

  const selectedBelt = belts.find((b) => scope === `belt-${b.order}`)
  if (selectedBelt || scope === 'all') {
    return (
      <React.Suspense
        fallback={
          <div className="flex flex-col items-center justify-center p-16 space-y-3">
            <div className="w-5 h-5 border-2 border-red-500 border-t-transparent rounded-full animate-spin" />
            <span className="text-xs text-neutral-400">Loading questions...</span>
          </div>
        }
      >
        <SuperAdminQuestionsPage
          key={scope}
          initialBelt={selectedBelt?.order}
          availableBelts={belts}
          backRoute={PRACTICE_RECORDS_ROUTE}
          backLabel="Back to Manage Questions"
          customTitle={selectedBelt ? `${selectedBelt.name} (${selectedBelt.title}) Questions` : 'All Practice Questions'}
          customDescription={RECORDS_NOTE}
        />
      </React.Suspense>
    )
  }

  return (
    <div className="space-y-6">
      {/* Alerts */}
      {error && !isBeltModalOpen && (
        <div className="p-3.5 bg-red-950/60 border border-red-800/80 rounded-xl text-red-200 text-xs flex items-center justify-between">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />
            <span>{error}</span>
          </div>
          <button onClick={() => setError(null)} className="text-neutral-400 hover:text-white">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {successMessage && (
        <div className="p-3.5 bg-emerald-950/60 border border-emerald-800/80 rounded-xl text-emerald-200 text-xs flex items-center justify-between">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>{successMessage}</span>
          </div>
          <button onClick={() => setSuccessMessage(null)} className="text-neutral-400 hover:text-white">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      <div className="flex items-center justify-between gap-4">
        <h2 className="text-lg font-bold text-white">Manage Questions</h2>
        <button
          type="button"
          onClick={() => navigate(`${PRACTICE_RECORDS_ROUTE}/all`)}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-neutral-900 hover:bg-neutral-800 text-neutral-200 border border-neutral-800 text-xs font-semibold transition-colors shrink-0"
        >
          <span>All questions</span>
          <ArrowRight className="w-3.5 h-3.5" />
        </button>
      </div>

      <ViewOnlyNote>{RECORDS_NOTE}</ViewOnlyNote>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {filteredBelts.map((belt) => {
          return (
            <div
              key={belt.id}
              className="bg-neutral-900/90 border border-neutral-800 hover:border-amber-500/40 rounded-2xl p-5 flex flex-col justify-between transition-all duration-200 shadow-md group"
            >
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2.5">
                    <span
                      className="w-4 h-4 rounded-full border border-white/20 shadow-sm"
                      style={{ backgroundColor: belt.color }}
                    />
                    <span className="text-xs font-bold font-mono text-neutral-400 uppercase tracking-wider">
                      {belt.name}
                    </span>
                    <span className="text-[11px] font-bold text-white bg-neutral-800 px-2 py-0.5 rounded-full border border-neutral-700">
                      {belt.title}
                    </span>
                  </div>

                  <button
                    onClick={() => handleOpenEditBelt(belt)}
                    className="p-1.5 rounded-lg bg-neutral-800 hover:bg-neutral-700 text-neutral-400 hover:text-white transition-colors text-xs flex items-center gap-1"
                    title="Edit Belt Details"
                  >
                    <Edit2 className="w-3.5 h-3.5" />
                    <span className="text-[11px]">Edit</span>
                  </button>
                </div>

                <div>
                  <p className="text-xs text-neutral-300 leading-relaxed">
                    {belt.description}
                  </p>
                </div>
              </div>

              <div className="pt-4 mt-4 border-t border-neutral-800/80 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-bold text-amber-400 font-mono">
                    {belt.problemCount} Questions
                  </span>
                  <span className="text-[10px] text-neutral-400">
                    • {belt.publishedCount} Published
                  </span>
                </div>

                <button
                  onClick={() => navigate(`${PRACTICE_RECORDS_ROUTE}/belt-${belt.order}`)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-600/20 hover:bg-amber-600/30 text-amber-300 border border-amber-500/30 text-xs font-semibold transition-colors"
                >
                  <span>Manage questions</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )
        })}
      </div>

      {/* ─── EDIT BELT MODAL ─── */}
      {isBeltModalOpen && editingBelt && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-[#121212] border border-neutral-800 rounded-2xl w-full max-w-md p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between pb-3 border-b border-neutral-800">
              <h3 className="text-base font-bold text-white flex items-center gap-2">
                <Trophy className="w-5 h-5 text-amber-400" />
                <span>Edit {editingBelt.name}</span>
              </h3>
              <button
                onClick={() => setIsBeltModalOpen(false)}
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

            {error && (
              <p role="alert" className="p-3 rounded-lg bg-red-950/60 border border-red-800/80 text-red-200 text-xs">
                {error}
              </p>
            )}

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-neutral-800">
              <button
                onClick={() => setIsBeltModalOpen(false)}
                className="px-4 py-2 rounded-lg bg-neutral-800 hover:bg-neutral-700 text-xs font-semibold text-neutral-300"
              >
                Cancel
              </button>
              <button
                onClick={handleSaveBelt}
                className="px-4 py-2 rounded-lg bg-amber-600 hover:bg-amber-500 text-xs font-semibold text-white shadow-md shadow-amber-900/30"
              >
                Save Belt Record
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
