import React, { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeft, ArrowRight, ExternalLink, Info, Search } from 'lucide-react'
import {
  formatAvailableLanguagesLine,
  getLearnQuestionsByTopic,
  searchLearnTopics,
  type LearnCodingTopic,
  type LearnQuestion,
} from '@/data/learn/coding'
import { FormattedText } from '@/components/common/FormattedText'
import { cn } from '@/lib/utils'

/**
 * Super Admin view of Learn > Coding.
 * Reads the same topics and questions as the student pages (`@/data/learn/coding`),
 * so the two can never show different content.
 */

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

const ReadOnlyNote: React.FC = () => (
  <p className="flex items-start gap-2 text-xs text-neutral-400 bg-neutral-900/60 border border-neutral-800 rounded-xl px-3.5 py-2.5">
    <Info className="w-4 h-4 text-sky-400 shrink-0" aria-hidden="true" />
    <span>
      This is exactly what students see in Learn → Coding. These problems are built into the app, so they are
      view-only here.
    </span>
  </p>
)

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

      <ReadOnlyNote />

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

const TextBlock: React.FC<{ label: string; text?: string }> = ({ label, text }) =>
  text ? (
    <div className="space-y-1.5">
      <h4 className="text-[11px] font-bold text-neutral-400 uppercase tracking-wider">{label}</h4>
      <FormattedText
        as="div"
        text={text}
        className="block bg-neutral-950 p-3.5 rounded-xl border border-neutral-800 text-xs text-neutral-200 leading-relaxed whitespace-pre-wrap"
      />
    </div>
  ) : null

const QuestionDetail: React.FC<{ topic: LearnCodingTopic; question: LearnQuestion }> = ({ topic, question }) => (
  <div className="space-y-5">
    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
      <div className="space-y-1.5">
        <div className="flex items-center gap-2 flex-wrap">
          <h3 className="text-lg font-bold text-white">{question.title}</h3>
          <DifficultyBadge difficulty={question.difficulty} />
        </div>
        <p className="text-xs text-neutral-400">
          Languages: {formatAvailableLanguagesLine(question.languages)} • Tests: {question.testCaseMeta.visibleCount}{' '}
          visible, {question.testCaseMeta.hiddenCount} hidden
        </p>
      </div>
      <Link
        to={`/learn/coding/${topic.id}/${question.slug}`}
        target="_blank"
        rel="noopener noreferrer"
        className="px-3 py-1.5 rounded-lg bg-neutral-950 hover:bg-neutral-800 text-neutral-300 border border-neutral-800 text-xs font-semibold flex items-center gap-1.5 transition-colors self-start shrink-0"
      >
        <ExternalLink className="w-3.5 h-3.5 text-emerald-400" />
        <span>Open as student</span>
      </Link>
    </div>

    <TextBlock label="Problem Statement" text={question.problemStatement} />
    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
      <TextBlock label="Input Format" text={question.inputFormat} />
      <TextBlock label="Output Format" text={question.outputFormat} />
    </div>
    <TextBlock label="Constraints" text={question.constraints} />

    <div className="space-y-2.5">
      <h4 className="text-[11px] font-bold text-neutral-400 uppercase tracking-wider">
        Examples ({question.examples.length})
      </h4>
      {question.examples.map((example, index) => (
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
          {example.explanation && <p className="text-xs text-neutral-400">{example.explanation}</p>}
        </div>
      ))}
    </div>
  </div>
)

export const LearnCodingTopicDetail: React.FC<{
  topic: LearnCodingTopic
  questionSlug?: string
  onSelectQuestion: (questionSlug: string) => void
  onBack: () => void
}> = ({ topic, questionSlug, onSelectQuestion, onBack }) => {
  const [searchQuery, setSearchQuery] = useState('')
  const questions = useMemo(() => getLearnQuestionsByTopic(topic.slug), [topic.slug])
  const visibleQuestions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    if (!q) return questions
    return questions.filter(
      (item) => item.title.toLowerCase().includes(q) || item.problemStatement.toLowerCase().includes(q)
    )
  }, [questions, searchQuery])
  const current = questions.find((item) => item.slug === questionSlug) || questions[0]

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
          Learn Coding
        </button>
        <span className="text-neutral-600">/</span>
        <span className="text-emerald-400 font-semibold truncate">{topic.title}</span>
      </nav>

      <div className="space-y-3">
        <button
          type="button"
          onClick={onBack}
          className="hover:text-white transition-colors flex items-center gap-1.5 text-xs text-neutral-400 font-semibold"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Back to Coding Topics</span>
        </button>
        <div className="flex items-center gap-3 flex-wrap">
          <h1 className="text-2xl font-extrabold text-white">{topic.title}</h1>
          <span className="text-xs font-mono font-bold text-neutral-300 bg-neutral-900 px-2.5 py-0.5 rounded-full border border-neutral-800">
            {questions.length} Problems
          </span>
        </div>
        <p className="text-sm text-neutral-400">{topic.description}</p>
      </div>

      <ReadOnlyNote />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-4 bg-neutral-900/90 rounded-2xl border border-neutral-800 overflow-hidden">
          <div className="p-3 border-b border-neutral-800 relative">
            <Search aria-hidden="true" className="w-4 h-4 text-neutral-400 absolute left-6 top-1/2 -translate-y-1/2" />
            <input
              id="learn-coding-problem-search"
              name="learn-coding-problem-search"
              type="search"
              aria-label="Search problems in this topic"
              placeholder="Search problems..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-9 pr-4 py-2 bg-neutral-950 border border-neutral-800 rounded-lg text-xs text-white placeholder-neutral-500 focus:outline-none focus:border-emerald-500"
            />
          </div>
          <ul className="max-h-72 lg:max-h-[640px] overflow-y-auto divide-y divide-neutral-800/80">
            {visibleQuestions.map((item) => {
              const isActive = item.slug === current?.slug
              return (
                <li key={item.id}>
                  <button
                    type="button"
                    aria-current={isActive ? 'true' : undefined}
                    onClick={() => onSelectQuestion(item.slug)}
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
            {visibleQuestions.length === 0 && (
              <li className="p-6 text-center text-xs text-neutral-400">No problems match your search.</li>
            )}
          </ul>
        </div>

        <div className="lg:col-span-8 bg-neutral-900/90 rounded-2xl border border-neutral-800 p-5 sm:p-6">
          {current && <QuestionDetail topic={topic} question={current} />}
        </div>
      </div>
    </div>
  )
}
