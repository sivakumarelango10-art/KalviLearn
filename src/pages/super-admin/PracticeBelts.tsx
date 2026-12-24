import React, { useMemo } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, ExternalLink } from 'lucide-react'
import { CURRICULA, type LanguageBelt } from '@/data/curriculum/index'
import { StudentProblemBrowser, ViewOnlyNote, type StudentProblem } from './StudentProblemBrowser'

/**
 * Super Admin view of Practice.
 * Reads the same belts and problems as the student pages (`@/data/curriculum`),
 * so the two can never show different content. Every language has the same problems
 * (see scripts/test-admin-learn-coding-sync.ts), so Python stands in for all of them.
 */

const LANGUAGES = Object.values(CURRICULA)
  .map((c) => c.name)
  .join(', ')

const VIEW_ONLY_NOTE =
  'This is what students see in Practice, in every language. To change something, use Manage Questions. Changes reach students within about a minute of saving.'

export const getStudentBelts = (): LanguageBelt[] => CURRICULA.python.belts

export const beltSlug = (belt: LanguageBelt) => `belt-${belt.order}`

export const PracticeBeltsGrid: React.FC<{
  belts: LanguageBelt[]
  onSelectBelt: (beltSlug: string) => void
}> = ({ belts, onSelectBelt }) => (
  <section aria-labelledby="practice-belts-heading" className="space-y-4">
    <div className="flex items-center justify-between gap-4 pt-2">
      <div>
        <h2 id="practice-belts-heading" className="text-lg font-bold text-white">
          Practice Belts
        </h2>
        <span className="text-xs text-neutral-400">Shown to students in Practice, in this order</span>
      </div>
      <Link
        to="/practice"
        target="_blank"
        rel="noopener noreferrer"
        className="px-3 py-1.5 rounded-lg bg-neutral-900 hover:bg-neutral-800 text-neutral-300 border border-neutral-800 text-xs font-semibold flex items-center gap-1.5 transition-colors shrink-0"
      >
        <ExternalLink className="w-3.5 h-3.5 text-red-400" />
        <span>Open student page</span>
      </Link>
    </div>

    <ViewOnlyNote>{VIEW_ONLY_NOTE}</ViewOnlyNote>

    {belts.length === 0 ? (
      <div className="bg-neutral-900/60 border border-neutral-800 rounded-2xl p-10 text-center text-sm text-neutral-400">
        No belts or problems match your search.
      </div>
    ) : (
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {belts.map((belt) => (
          <button
            key={belt.order}
            type="button"
            onClick={() => onSelectBelt(beltSlug(belt))}
            className="text-left bg-neutral-900/90 border border-neutral-800 hover:border-red-500/40 rounded-2xl p-5 flex flex-col justify-between transition-colors shadow-md group focus:outline-none focus-visible:ring-2 focus-visible:ring-red-500"
          >
            <span className="block space-y-3 w-full">
              <span className="flex items-center justify-between gap-3">
                <span
                  className="w-10 h-10 rounded-xl flex items-center justify-center text-white font-bold text-sm border border-white/20"
                  style={{ backgroundColor: belt.color }}
                  aria-hidden="true"
                >
                  B{belt.order}
                </span>
                <span className="text-xs font-mono font-bold text-neutral-300 bg-neutral-950 px-2.5 py-0.5 rounded-full border border-neutral-800">
                  {belt.problems.length} Problems
                </span>
              </span>
              <span className="block text-base font-bold text-white group-hover:text-red-400 transition-colors">
                {belt.name}
              </span>
              <span className="block text-xs text-neutral-400 leading-relaxed">{belt.description}</span>
            </span>
            <span className="pt-4 mt-4 border-t border-neutral-800/80 flex items-center gap-1.5 text-xs font-semibold text-red-300 w-full">
              <span>View problems</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </span>
          </button>
        ))}
      </div>
    )}
  </section>
)

export const PracticeBeltDetail: React.FC<{
  belt: LanguageBelt
  problemSlug?: string
  actions?: React.ReactNode
  onSelectProblem: (slug: string) => void
  onBack: () => void
}> = ({ belt, problemSlug, actions, onSelectProblem, onBack }) => {
  const problems = useMemo<StudentProblem[]>(
    () =>
      belt.problems.map((p) => {
        const hiddenCount = p.testCases.filter((t) => t.isHidden).length
        return {
          id: p.slug,
          slug: p.slug,
          order: p.order,
          title: p.title,
          difficulty: p.difficulty,
          languages: LANGUAGES,
          visibleCount: p.testCases.length - hiddenCount,
          hiddenCount,
          statement: p.description,
          inputFormat: p.inputFormat,
          outputFormat: p.outputFormat,
          constraints: p.constraints,
          examples: p.examples || [],
          studentUrl: `/practice/python/${p.slug}`,
        }
      }),
    [belt]
  )
  return (
    <StudentProblemBrowser
      sectionName="Practice Coding"
      backLabel="Back to Practice Belts"
      title={belt.name}
      description={belt.description}
      note={VIEW_ONLY_NOTE}
      problems={problems}
      problemSlug={problemSlug}
      actions={actions}
      onSelectProblem={onSelectProblem}
      onBack={onBack}
    />
  )
}
