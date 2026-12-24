import React, { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, ArrowRight, Search, Terminal } from 'lucide-react'
import { SUPPORTED_LANGUAGES } from '@/data/curriculum/index'
import { refreshPracticeContent, usePracticeContentVersion } from '@/data/practiceBank'
import { cn } from '@/lib/utils'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'
import { beltSlug, getStudentBelts, PracticeBeltDetail, PracticeBeltsGrid } from './PracticeBelts'
import { PRACTICE_RECORDS_ROUTE, PracticeQuestionRecords } from './PracticeQuestionRecords'

const PRACTICE_CODING_ROUTE = '/super-admin/content/practice-coding'

export const SuperAdminPracticeCodingPage: React.FC = () => {
  useDocumentTitle('Practice Coding')
  // Everything open on this page lives in the URL, so refresh, Back and shared links work:
  // /belt-3, /belt-3/<problem>, /records, /records/belt-3, /records/all
  const { beltId, slug } = useParams<{ beltId?: string; slug?: string }>()
  const navigate = useNavigate()
  const [searchQuery, setSearchQuery] = useState('')

  const showRecords = beltId === 'records'
  const contentVersion = usePracticeContentVersion()
  // Coming back from the question manager: show what was just saved.
  useEffect(() => {
    if (!showRecords) void refreshPracticeContent()
  }, [showRecords])

  const belts = useMemo(() => getStudentBelts(), [contentVersion])
  const problems = useMemo(() => belts.flatMap((b) => b.problems), [belts])
  const countOf = (difficulty: string) => problems.filter((p) => p.difficulty === difficulty).length
  const filteredBelts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    if (!q) return belts
    return belts.filter(
      (b) =>
        b.name.toLowerCase().includes(q) ||
        b.description.toLowerCase().includes(q) ||
        b.problems.some((p) => p.title.toLowerCase().includes(q))
    )
  }, [belts, searchQuery])

  const selectedBelt = belts.find((b) => beltSlug(b) === beltId)

  if (selectedBelt) {
    return (
      <PracticeBeltDetail
        key={selectedBelt.order}
        belt={selectedBelt}
        problemSlug={slug}
        onSelectProblem={(problem) =>
          navigate(`${PRACTICE_CODING_ROUTE}/${beltSlug(selectedBelt)}/${problem}`, { replace: true })
        }
        onBack={() => navigate(PRACTICE_CODING_ROUTE)}
        actions={
          <Link
            to={`${PRACTICE_RECORDS_ROUTE}/${beltSlug(selectedBelt)}`}
            className="text-xs font-semibold text-neutral-300 hover:text-white flex items-center gap-1.5 transition-colors"
          >
            <span>Manage questions in this belt</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        }
      />
    )
  }

  if (showRecords && slug) {
    return (
      <div className="min-h-screen bg-[#0a0a0a] text-white p-6 sm:p-8">
        <PracticeQuestionRecords scope={slug} searchQuery="" />
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-[#0a0a0a] text-white p-6 sm:p-8 space-y-6">
      <div className="pb-4 border-b border-neutral-800">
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
            <h1 className="text-2xl font-extrabold text-white">Practice Coding Management</h1>
            <p className="text-xs sm:text-sm text-neutral-400 mt-0.5">
              The belts and problems students see in Practice, and the tools to edit them.
            </p>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        <div className="bg-neutral-900/80 border border-neutral-800 rounded-xl p-4">
          <span className="text-[11px] font-bold uppercase tracking-wider text-neutral-400">Practice Belts</span>
          <div className="text-2xl font-black text-amber-400 mt-1">{belts.length} Belts</div>
          <span className="text-[11px] text-neutral-400">Yellow to Black</span>
        </div>
        <div className="bg-neutral-900/80 border border-neutral-800 rounded-xl p-4">
          <span className="text-[11px] font-bold uppercase tracking-wider text-neutral-400">Problems</span>
          <div className="text-2xl font-black text-white mt-1">{problems.length} Problems</div>
          <span className="text-[11px] text-neutral-400">Same in every language</span>
        </div>
        <div className="bg-neutral-900/80 border border-neutral-800 rounded-xl p-4">
          <span className="text-[11px] font-bold uppercase tracking-wider text-neutral-400">Difficulty</span>
          <div className="text-2xl font-black text-red-400 mt-1">{countOf('Hard')} Hard</div>
          <span className="text-[11px] text-neutral-400">{countOf('Easy')} easy, {countOf('Medium')} medium</span>
        </div>
        <div className="bg-neutral-900/80 border border-neutral-800 rounded-xl p-4">
          <span className="text-[11px] font-bold uppercase tracking-wider text-neutral-400">Languages</span>
          <div className="text-2xl font-black text-emerald-400 mt-1">{SUPPORTED_LANGUAGES.length} Languages</div>
          <span className="text-[11px] text-neutral-400">Python, Java, JavaScript, C++</span>
        </div>
      </div>

      <div className="flex flex-col sm:flex-row items-center justify-between gap-3 bg-neutral-900/60 p-3 rounded-xl border border-neutral-800">
        <div className="flex flex-wrap items-center gap-1.5 w-full sm:w-auto">
          {[
            { label: `Practice Belts (${belts.length})`, to: PRACTICE_CODING_ROUTE, active: !showRecords },
            { label: 'Manage Questions', to: PRACTICE_RECORDS_ROUTE, active: showRecords },
          ].map((tab) => (
            <Link
              key={tab.to}
              to={tab.to}
              aria-current={tab.active ? 'page' : undefined}
              className={cn(
                'px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors',
                tab.active
                  ? 'bg-red-600/30 text-red-300 border border-red-500/40'
                  : 'text-neutral-400 hover:text-white'
              )}
            >
              {tab.label}
            </Link>
          ))}
        </div>
        <div className="relative w-full sm:w-80">
          <Search aria-hidden="true" className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            id="practice-coding-search"
            name="practice-coding-search"
            type="search"
            aria-label="Search belts or problems"
            placeholder={showRecords ? 'Search belts...' : 'Search belts or problems...'}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pl-9 pr-4 py-2 bg-neutral-950 border border-neutral-800 rounded-lg text-xs text-white placeholder-neutral-500 focus:outline-none focus:border-red-500"
          />
        </div>
      </div>

      {showRecords ? (
        <PracticeQuestionRecords searchQuery={searchQuery} />
      ) : (
        <PracticeBeltsGrid belts={filteredBelts} onSelectBelt={(id) => navigate(`${PRACTICE_CODING_ROUTE}/${id}`)} />
      )}
    </div>
  )
}
