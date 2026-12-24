import React, { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeft, ExternalLink, Info, Search } from 'lucide-react'
import { FormattedText } from '@/components/common/FormattedText'
import { cn } from '@/lib/utils'

/** One problem as students get it. Never carries hidden test inputs, only how many there are. */
export interface StudentProblem {
  id: string
  slug: string
  order: number
  title: string
  difficulty?: string
  languages: string
  visibleCount: number
  hiddenCount: number
  statement: string
  inputFormat?: string
  outputFormat?: string
  constraints?: string
  examples: Array<{ input: string; output: string; explanation?: string }>
  studentUrl: string
}

// FormattedText styles inline code for light pages.
const DARK_INLINE_CODE = '[&_code]:!bg-neutral-800 [&_code]:!text-neutral-200 [&_code]:!border-neutral-700'

const DIFFICULTY_STYLES: Record<string, string> = {
  Easy: 'bg-emerald-950/50 text-emerald-400 border-emerald-800/50',
  Medium: 'bg-amber-950/50 text-amber-400 border-amber-800/50',
  Hard: 'bg-rose-950/50 text-rose-400 border-rose-800/50',
}

const DifficultyBadge: React.FC<{ difficulty?: string }> = ({ difficulty }) =>
  difficulty ? (
    <span
      className={cn(
        'text-[10px] font-bold px-2 py-0.5 rounded-full border shrink-0',
        DIFFICULTY_STYLES[difficulty] || 'bg-neutral-800 text-neutral-300 border-neutral-700'
      )}
    >
      {difficulty}
    </span>
  ) : null

export const ViewOnlyNote: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <p className="flex items-start gap-2 text-xs text-neutral-400 bg-neutral-900/60 border border-neutral-800 rounded-xl px-3.5 py-2.5">
    <Info className="w-4 h-4 text-sky-400 shrink-0" aria-hidden="true" />
    <span>{children}</span>
  </p>
)

const TextBlock: React.FC<{ label: string; text?: string }> = ({ label, text }) =>
  text ? (
    <div className="space-y-1.5">
      <h4 className="text-[11px] font-bold text-neutral-400 uppercase tracking-wider">{label}</h4>
      <FormattedText
        as="div"
        text={text}
        className={cn(
          'bg-neutral-950 p-3.5 rounded-xl border border-neutral-800 text-xs text-neutral-200 leading-relaxed whitespace-pre-wrap',
          DARK_INLINE_CODE
        )}
      />
    </div>
  ) : null

const ProblemDetail: React.FC<{ problem: StudentProblem }> = ({ problem }) => (
  <div className="space-y-5">
    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
      <div className="space-y-1.5">
        <div className="flex items-center gap-2 flex-wrap">
          <h3 className="text-lg font-bold text-white">{problem.title}</h3>
          <DifficultyBadge difficulty={problem.difficulty} />
        </div>
        <p className="text-xs text-neutral-400">
          Languages: {problem.languages} • Tests: {problem.visibleCount}{' '}
          visible, {problem.hiddenCount} hidden
        </p>
      </div>
      <Link
        to={problem.studentUrl}
        target="_blank"
        rel="noopener noreferrer"
        className="px-3 py-1.5 rounded-lg bg-neutral-950 hover:bg-neutral-800 text-neutral-300 border border-neutral-800 text-xs font-semibold flex items-center gap-1.5 transition-colors self-start shrink-0"
      >
        <ExternalLink className="w-3.5 h-3.5 text-emerald-400" />
        <span>Open as student</span>
      </Link>
    </div>

    <TextBlock label="Problem Statement" text={problem.statement} />
    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
      <TextBlock label="Input Format" text={problem.inputFormat} />
      <TextBlock label="Output Format" text={problem.outputFormat} />
    </div>
    <TextBlock label="Constraints" text={problem.constraints} />

    <div className="space-y-2.5">
      <h4 className="text-[11px] font-bold text-neutral-400 uppercase tracking-wider">
        Examples ({problem.examples.length})
      </h4>
      {problem.examples.map((example, index) => (
        <div key={index} className="bg-neutral-950 border border-neutral-800 rounded-xl p-3.5 space-y-2">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-[11px]">
            {(['input', 'output'] as const).map((field) => (
              <div key={field}>
                <span className="text-neutral-400 block text-[10px] font-semibold mb-1 capitalize">{field}</span>
                <pre className="bg-neutral-900/60 p-2.5 rounded-lg font-mono text-neutral-200 whitespace-pre-wrap break-words">
                  {example[field] || '(empty)'}
                </pre>
              </div>
            ))}
          </div>
          <FormattedText
            as="p"
            text={example.explanation}
            className={cn('text-xs text-neutral-400', DARK_INLINE_CODE)}
          />
        </div>
      ))}
    </div>
  </div>
)

/** Read-only list + detail view of a set of problems, shared by the admin Learn and Practice pages. */
export const StudentProblemBrowser: React.FC<{
  sectionName: string
  backLabel: string
  title: string
  description: string
  note: React.ReactNode
  problems: StudentProblem[]
  problemSlug?: string
  actions?: React.ReactNode
  onSelectProblem: (slug: string) => void
  onBack: () => void
}> = ({
  sectionName,
  backLabel,
  title,
  description,
  note,
  problems,
  problemSlug,
  actions,
  onSelectProblem,
  onBack,
}) => {
  const [searchQuery, setSearchQuery] = useState('')
  const visibleProblems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    if (!q) return problems
    return problems.filter(
      (item) => item.title.toLowerCase().includes(q) || item.statement.toLowerCase().includes(q)
    )
  }, [problems, searchQuery])
  const current = problems.find((item) => item.slug === problemSlug) || problems[0]

  return (
    <div className="min-h-screen bg-[#0a0a0a] text-white p-6 sm:p-8 space-y-6">
      <nav
        aria-label="Breadcrumb"
        className="flex items-center gap-2 text-xs text-neutral-400 pb-2 border-b border-neutral-800"
      >
        <Link to="/super-admin/content" className="hover:text-white transition-colors">
          Content
        </Link>
        <span className="text-neutral-600">/</span>
        <button type="button" onClick={onBack} className="hover:text-white transition-colors">
          {sectionName}
        </button>
        <span className="text-neutral-600">/</span>
        <span className="text-emerald-400 font-semibold truncate">{title}</span>
      </nav>

      <div className="space-y-3">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <button
            type="button"
            onClick={onBack}
            className="hover:text-white transition-colors flex items-center gap-1.5 text-xs text-neutral-400 font-semibold"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>{backLabel}</span>
          </button>
          {actions}
        </div>
        <div className="flex items-center gap-3 flex-wrap">
          <h1 className="text-2xl font-extrabold text-white">{title}</h1>
          <span className="text-xs font-mono font-bold text-neutral-300 bg-neutral-900 px-2.5 py-0.5 rounded-full border border-neutral-800">
            {problems.length} Problems
          </span>
        </div>
        <p className="text-sm text-neutral-400">{description}</p>
      </div>

      <ViewOnlyNote>{note}</ViewOnlyNote>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-4 bg-neutral-900/90 rounded-2xl border border-neutral-800 overflow-hidden">
          <div className="p-3 border-b border-neutral-800 relative">
            <Search aria-hidden="true" className="w-4 h-4 text-neutral-400 absolute left-6 top-1/2 -translate-y-1/2" />
            <input
              id="student-problem-search"
              name="student-problem-search"
              type="search"
              aria-label="Search this problem list"
              placeholder="Search problems..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-9 pr-4 py-2 bg-neutral-950 border border-neutral-800 rounded-lg text-xs text-white placeholder-neutral-500 focus:outline-none focus:border-emerald-500"
            />
          </div>
          <ul className="max-h-72 lg:max-h-[640px] overflow-y-auto divide-y divide-neutral-800/80">
            {visibleProblems.map((item) => {
              const isActive = item.slug === current?.slug
              return (
                <li key={item.id}>
                  <button
                    type="button"
                    aria-current={isActive ? 'true' : undefined}
                    onClick={() => onSelectProblem(item.slug)}
                    className={cn(
                      'w-full text-left p-3.5 text-xs flex items-center justify-between gap-3 border-l-2 transition-colors',
                      isActive
                        ? 'bg-emerald-600/10 border-emerald-500 text-white font-semibold'
                        : 'border-transparent text-neutral-300 hover:text-white hover:bg-neutral-800/40'
                    )}
                  >
                    <span>
                      {item.order}. {item.title}
                    </span>
                    <DifficultyBadge difficulty={item.difficulty} />
                  </button>
                </li>
              )
            })}
            {visibleProblems.length === 0 && (
              <li className="p-6 text-center text-xs text-neutral-400">No problems match your search.</li>
            )}
          </ul>
        </div>

        <div className="lg:col-span-8 bg-neutral-900/90 rounded-2xl border border-neutral-800 p-5 sm:p-6">
          {current && <ProblemDetail problem={current} />}
        </div>
      </div>
    </div>
  )
}
