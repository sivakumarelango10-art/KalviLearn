import React, { useMemo } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, ExternalLink } from 'lucide-react'
import {
  formatAvailableLanguagesLine,
  getLearnQuestionsByTopic,
  searchLearnTopics,
  type LearnCodingTopic,
} from '@/data/learn/coding'
import { StudentProblemBrowser, ViewOnlyNote, type StudentProblem } from './StudentProblemBrowser'

/**
 * Super Admin view of Learn > Coding.
 * Reads the same topics and questions as the student pages (`@/data/learn/coding`),
 * so the two can never show different content.
 */

const VIEW_ONLY_NOTE =
  'This is exactly what students see in Learn → Coding. These problems are built into the app, so they are view-only here.'

export const LearnCodingTopicsGrid: React.FC<{
  searchQuery: string
  onSelectTopic: (topicSlug: string) => void
}> = ({ searchQuery, onSelectTopic }) => {
  const topics = useMemo(() => searchLearnTopics(searchQuery), [searchQuery])

  return (
    <section aria-labelledby="learn-coding-topics-heading" className="space-y-4">
      <div className="flex items-center justify-between gap-4 pt-2">
        <div>
          <h2 id="learn-coding-topics-heading" className="text-lg font-bold text-white">
            Coding Topics
          </h2>
          <span className="text-xs text-neutral-400">Shown to students in Learn → Coding, in this order</span>
        </div>
        <Link
          to="/learn/coding"
          target="_blank"
          rel="noopener noreferrer"
          className="px-3 py-1.5 rounded-lg bg-neutral-900 hover:bg-neutral-800 text-neutral-300 border border-neutral-800 text-xs font-semibold flex items-center gap-1.5 transition-colors shrink-0"
        >
          <ExternalLink className="w-3.5 h-3.5 text-emerald-400" />
          <span>Open student page</span>
        </Link>
      </div>

      <ViewOnlyNote>{VIEW_ONLY_NOTE}</ViewOnlyNote>

      {topics.length === 0 ? (
        <div className="bg-neutral-900/60 border border-neutral-800 rounded-2xl p-10 text-center text-sm text-neutral-400">
          No coding topics match your search.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {topics.map((topic) => {
            const Icon = topic.icon
            const problemCount = getLearnQuestionsByTopic(topic.slug).length
            return (
              <button
                key={topic.id}
                type="button"
                onClick={() => onSelectTopic(topic.slug)}
                className="text-left bg-neutral-900/90 border border-neutral-800 hover:border-emerald-500/40 rounded-2xl p-5 flex flex-col justify-between transition-colors shadow-md group focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
              >
                <span className="block space-y-3 w-full">
                  <span className="flex items-center justify-between gap-3">
                    <span className="p-2.5 rounded-xl bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                      <Icon className="w-5 h-5" />
                    </span>
                    <span className="text-xs font-mono font-bold text-neutral-300 bg-neutral-950 px-2.5 py-0.5 rounded-full border border-neutral-800">
                      {problemCount} Problems
                    </span>
                  </span>
                  <span className="block text-base font-bold text-white group-hover:text-emerald-400 transition-colors">
                    {topic.order}. {topic.title}
                  </span>
                  <span className="block text-xs text-neutral-400 leading-relaxed">{topic.description}</span>
                </span>
                <span className="pt-4 mt-4 border-t border-neutral-800/80 flex items-center gap-1.5 text-xs font-semibold text-emerald-300 w-full">
                  <span>View problems</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </span>
              </button>
            )
          })}
        </div>
      )}
    </section>
  )
}

export const LearnCodingTopicDetail: React.FC<{
  topic: LearnCodingTopic
  questionSlug?: string
  onSelectQuestion: (questionSlug: string) => void
  onBack: () => void
}> = ({ topic, questionSlug, onSelectQuestion, onBack }) => {
  const problems = useMemo<StudentProblem[]>(
    () =>
      getLearnQuestionsByTopic(topic.slug).map((q) => ({
        ...q,
        ...q.testCaseMeta,
        languages: formatAvailableLanguagesLine(q.languages),
        statement: q.problemStatement,
        studentUrl: `/learn/coding/${topic.id}/${q.slug}`,
      })),
    [topic]
  )
  return (
    <StudentProblemBrowser
      sectionName="Learn Coding"
      backLabel="Back to Coding Topics"
      title={topic.title}
      description={topic.description}
      note={VIEW_ONLY_NOTE}
      problems={problems}
      problemSlug={questionSlug}
      onSelectProblem={onSelectQuestion}
      onBack={onBack}
    />
  )
}
