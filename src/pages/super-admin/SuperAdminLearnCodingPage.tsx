import React, { useState, useEffect, useMemo } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import {
  Code,
  ArrowLeft,
  ArrowRight,
  Search,
  BookOpen,
  Clock,
  Code2,
  FileText,
  Sparkles,
  Copy,
  Check,
} from 'lucide-react'
import curriculumData from '@/data/curriculum.json'
import { getAllLearnQuestions, getAllLearnTopics, getLearnTopic } from '@/data/learn/coding'
import { AdminCurriculumModule, fetchCurriculumModules } from '@/lib/superAdminService'
import { cn } from '@/lib/utils'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'
import { LearnCodingTopicDetail, LearnCodingTopicsGrid } from './LearnCodingTopics'

const SuperAdminQuestionsPage = React.lazy(() =>
  import('./SuperAdminQuestionsPage').then((m) => ({ default: m.SuperAdminQuestionsPage }))
)

interface CurriculumExample {
  input?: string
  output?: string
  explanation?: string
}

interface CurriculumUnit {
  order: number
  title: string
  concept?: string
  content?: string
  approach?: string
  codingQuestion?: string
  inputFormat?: string
  outputFormat?: string
  readingTimeMinutes?: number
  codeSnippets?: {
    python?: string
    cpp?: string
    java?: string
    javascript?: string
  }
  examples?: CurriculumExample[]
}

interface CurriculumModule {
  order: number
  title: string
  description?: string
  learningUnits: CurriculumUnit[]
}

const LEARN_CODING_ROUTE = '/super-admin/content/learn-coding'

const CURRICULUM_MODULES = curriculumData as unknown as CurriculumModule[]

/**
 * Rich text parser for inline markdown formatting
 */
function parseRichText(text?: string): React.ReactNode {
  if (!text) return null
  const tokens = text.split(/(\*\*[^*]+\*\*|`[^`]+`|\*[^*]+\*)/g)
  return tokens.map((token, index) => {
    if (token.startsWith('**') && token.endsWith('**') && token.length >= 4) {
      return (
        <strong key={index} className="font-bold text-white">
          {token.slice(2, -2)}
        </strong>
      )
    }
    if (token.startsWith('`') && token.endsWith('`') && token.length >= 2) {
      return (
        <code
          key={index}
          className="px-1.5 py-0.5 rounded bg-neutral-800 text-amber-300 font-mono text-[11px] border border-neutral-750"
        >
          {token.slice(1, -1)}
        </code>
      )
    }
    if (token.startsWith('*') && token.endsWith('*') && token.length >= 2) {
      return (
        <em key={index} className="italic text-neutral-300">
          {token.slice(1, -1)}
        </em>
      )
    }
    return <React.Fragment key={index}>{token}</React.Fragment>
  })
}

export const SuperAdminLearnCodingPage: React.FC = () => {
  useDocumentTitle('Learn Coding Curriculum')
  const { topicId: urlTopicId, slug: urlQuestionSlug } = useParams<{ topicId?: string; slug?: string }>()
  const navigate = useNavigate()

  // The open topic/problem live in the URL so refresh, Back and shared links work.
  const selectedTopic = getLearnTopic(urlTopicId)

  const [activeGroup, setActiveGroup] = useState<'topics' | 'curriculum'>('topics')
  const [searchQuery, setSearchQuery] = useState('')

  const [dbModules, setDbModules] = useState<AdminCurriculumModule[]>([])

  useEffect(() => {
    async function loadCurriculum() {
      try {
        const res = await fetchCurriculumModules()
        if (res.success && res.data?.modules && res.data.modules.length > 0) {
          setDbModules(res.data.modules)
        }
      } catch (err: any) {
        console.warn('Using fallback curriculum metadata:', err?.message)
      }
    }
    loadCurriculum()
  }, [])

  const activeModules = useMemo(() => {
    if (dbModules.length > 0) return dbModules
    return CURRICULUM_MODULES.map((m, mIdx) => ({
      ...m,
      id: (m as any).id || `mock-module-${m.order || mIdx + 1}`,
      learningUnits: (m.learningUnits || []).map((u, uIdx) => ({
        ...u,
        id: (u as any).id || `mock-unit-${m.order || mIdx + 1}-${u.order || uIdx + 1}`,
      })),
    })) as unknown as AdminCurriculumModule[]
  }, [dbModules])

  // Curriculum group state
  const [selectedModuleOrder, setSelectedModuleOrder] = useState<number | null>(null)
  const [selectedUnitOrder, setSelectedUnitOrder] = useState<number>(1)
  const [activeSnippetLang, setActiveSnippetLang] = useState<'python' | 'cpp' | 'java' | 'javascript'>('python')
  const [copiedSnippet, setCopiedSnippet] = useState(false)

  // Total curriculum units count
  const totalCurriculumUnits = useMemo(() => {
    return activeModules.reduce((sum, m) => sum + (m.learningUnits?.length || 0), 0)
  }, [activeModules])

  // Filtered curriculum modules
  const filteredModules = useMemo(() => {
    if (!searchQuery.trim()) return activeModules
    const q = searchQuery.toLowerCase().trim()
    return activeModules.filter(
      (m) =>
        m.title.toLowerCase().includes(q) ||
        (m.description || '').toLowerCase().includes(q) ||
        m.learningUnits.some((u) => u.title.toLowerCase().includes(q) || (u.concept || '').toLowerCase().includes(q))
    )
  }, [searchQuery, activeModules])

  // Active module & unit derived state when a module is opened
  const currentModule = useMemo(() => {
    if (selectedModuleOrder === null) return null
    return activeModules.find((m) => m.order === selectedModuleOrder) || null
  }, [selectedModuleOrder, activeModules])

  const currentUnit = useMemo(() => {
    if (!currentModule || !currentModule.learningUnits.length) return null
    return (
      currentModule.learningUnits.find((u) => u.order === selectedUnitOrder) ||
      currentModule.learningUnits[0]
    )
  }, [currentModule, selectedUnitOrder])

  const currentUnitIndex = useMemo(() => {
    if (!currentModule || !currentUnit) return -1
    return currentModule.learningUnits.findIndex((u) => u.order === currentUnit.order)
  }, [currentModule, currentUnit])

  const hasPrevUnit = currentUnitIndex > 0
  const hasNextUnit =
    currentUnitIndex >= 0 &&
    currentModule !== null &&
    currentUnitIndex < currentModule.learningUnits.length - 1

  const handlePrevUnit = () => {
    if (hasPrevUnit && currentModule) {
      setSelectedUnitOrder(currentModule.learningUnits[currentUnitIndex - 1].order)
    }
  }

  const handleNextUnit = () => {
    if (hasNextUnit && currentModule) {
      setSelectedUnitOrder(currentModule.learningUnits[currentUnitIndex + 1].order)
    }
  }

  // --- SUB-VIEW: CODING TOPIC AND ITS PROBLEMS (same content as the student page) ---
  if (selectedTopic) {
    return (
      <LearnCodingTopicDetail
        key={selectedTopic.id}
        topic={selectedTopic}
        questionSlug={urlQuestionSlug}
        onSelectQuestion={(slug) => navigate(`${LEARN_CODING_ROUTE}/${selectedTopic.slug}/${slug}`, { replace: true })}
        onBack={() => navigate(LEARN_CODING_ROUTE)}
      />
    )
  }

  // --- SUB-VIEW 1: DETAILED MODULE LEARNING UNITS WORKSPACE ---
  if (currentModule && currentUnit) {
    return (
      <div className="min-h-screen bg-[#0a0a0a] text-white p-6 sm:p-8 space-y-6 select-none">
        {/* Breadcrumb Navigation */}
        <nav aria-label="Breadcrumb" className="flex items-center gap-2 text-xs text-neutral-400 pb-2 border-b border-neutral-800">
          <Link to="/super-admin/content" className="hover:text-white transition-colors">
            Content
          </Link>
          <span className="text-neutral-600">/</span>
          <button
            onClick={() => setSelectedModuleOrder(null)}
            className="hover:text-white transition-colors text-neutral-400"
          >
            Learn Coding
          </button>
          <span className="text-neutral-600">/</span>
          <span className="text-emerald-400 font-semibold truncate">
            Module {currentModule.order}: {currentModule.title}
          </span>
        </nav>

        {/* Header Bar */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-2">
          <button
            onClick={() => setSelectedModuleOrder(null)}
            className="hover:text-white transition-colors flex items-center gap-1.5 text-xs text-neutral-400 font-semibold self-start"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to Course Modules</span>
          </button>

          <div className="flex items-center gap-2">
            <Link
              to="/super-admin/content/courses"
              className="px-3 py-1.5 rounded-lg bg-neutral-900 hover:bg-neutral-800 text-neutral-300 border border-neutral-800 text-xs font-semibold flex items-center gap-1.5 transition-colors"
            >
              <BookOpen className="w-3.5 h-3.5 text-blue-400" />
              <span>Open in Courses Manager</span>
            </Link>
          </div>
        </div>

        {/* 2-Panel Module Units Workspace */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left: Unit Navigation List (4 cols) */}
          <div className="lg:col-span-4 bg-neutral-900/90 rounded-2xl border border-neutral-800 shadow-xl overflow-hidden flex flex-col h-[760px]">
            <div className="p-4 border-b border-neutral-800 bg-neutral-950/60 space-y-2">
              <span className="text-[11px] font-mono font-bold text-neutral-400 uppercase tracking-wider block">
                Module {currentModule.order} Syllabus
              </span>
              <h2 className="text-base font-bold text-white truncate">
                {currentModule.title}
              </h2>
              <span className="text-xs text-neutral-500 font-mono">
                {currentModule.learningUnits.length} Structured Learning Units
              </span>
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-neutral-800/80 custom-scrollbar">
              {currentModule.learningUnits.map((u) => {
                const isActive = u.order === currentUnit.order
                return (
                  <div
                    key={u.order}
                    onClick={() => setSelectedUnitOrder(u.order)}
                    className={cn(
                      'p-3.5 text-xs cursor-pointer transition-all flex items-center justify-between border-l-2',
                      isActive
                        ? 'bg-emerald-600/10 border-emerald-500 text-white font-semibold'
                        : 'border-transparent text-neutral-400 hover:text-neutral-200 hover:bg-neutral-800/40'
                    )}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="w-5 h-5 rounded bg-neutral-800 border border-neutral-700 flex items-center justify-center text-[10px] font-mono text-neutral-300 shrink-0">
                        {u.order}
                      </span>
                      <span className="truncate">{u.title}</span>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {u.readingTimeMinutes && (
                        <span className="text-[10px] text-neutral-500 font-mono">
                          {u.readingTimeMinutes}m
                        </span>
                      )}
                      {isActive && (
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
          </div>

          {/* Right: Selected Unit Content Panel (8 cols) */}
          <div className="lg:col-span-8 bg-neutral-900/90 rounded-2xl border border-neutral-800 shadow-xl overflow-hidden flex flex-col h-[760px]">
            {/* Header */}
            <div className="p-5 border-b border-neutral-800 bg-neutral-950/70 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <div className="flex items-center gap-2 mb-1">
                  <span className="text-[11px] font-mono font-bold text-neutral-400 uppercase tracking-wider">
                    Unit {currentUnit.order} of {currentModule.learningUnits.length}
                  </span>
                  {currentUnit.readingTimeMinutes && (
                    <span className="text-[10px] text-neutral-400 flex items-center gap-1 font-mono">
                      <Clock className="w-3 h-3 text-neutral-500" />
                      {currentUnit.readingTimeMinutes}m read
                    </span>
                  )}
                </div>
                <h3 className="text-xl font-bold text-white">
                  {currentUnit.title}
                </h3>
              </div>

              {/* Multilingual Switcher Header */}
              <div className="flex items-center gap-1 bg-neutral-950 p-1 rounded-lg border border-neutral-800">
                {(['python', 'cpp', 'java', 'javascript'] as const).map((lang) => (
                  <button
                    key={lang}
                    type="button"
                    onClick={() => setActiveSnippetLang(lang)}
                    className={cn(
                      'px-2.5 py-1 rounded text-[11px] font-semibold transition-colors',
                      activeSnippetLang === lang
                        ? 'bg-emerald-600 text-white'
                        : 'text-neutral-400 hover:text-white'
                    )}
                  >
                    {lang === 'python'
                      ? 'Python'
                      : lang === 'cpp'
                      ? 'C++'
                      : lang === 'java'
                      ? 'Java'
                      : 'JavaScript'}
                  </button>
                ))}
              </div>
            </div>

            {/* Scrollable Body */}
            <div className="flex-1 overflow-y-auto p-6 space-y-6 text-xs custom-scrollbar">
              {/* Concept & Theory */}
              <div className="space-y-2">
                <h4 className="text-xs font-bold text-neutral-300 uppercase tracking-wider flex items-center gap-2">
                  <FileText className="w-4 h-4 text-emerald-400" />
                  <span>Concept & Theory</span>
                </h4>
                <div className="bg-neutral-950 p-4 rounded-xl border border-neutral-800 text-neutral-300 text-xs leading-relaxed whitespace-pre-wrap">
                  {parseRichText(currentUnit.concept || currentUnit.content || 'Theoretical explanation available in lesson curriculum.')}
                </div>
              </div>

              {/* How to Approach */}
              {currentUnit.approach && (
                <div className="space-y-2">
                  <h4 className="text-xs font-bold text-neutral-300 uppercase tracking-wider flex items-center gap-2">
                    <Sparkles className="w-4 h-4 text-amber-400" />
                    <span>How to Approach This Concept</span>
                  </h4>
                  <div className="bg-neutral-950 p-4 rounded-xl border border-neutral-800 text-neutral-300 text-xs leading-relaxed whitespace-pre-wrap">
                    {parseRichText(currentUnit.approach)}
                  </div>
                </div>
              )}

              {/* Multilingual Code Snippets */}
              {currentUnit.codeSnippets && (
                <div className="space-y-2">
                  <h4 className="text-xs font-bold text-neutral-300 uppercase tracking-wider flex items-center gap-2">
                    <Code2 className="w-4 h-4 text-emerald-400" />
                    <span>Multilingual Code Snippet ({activeSnippetLang})</span>
                  </h4>

                  <div className="relative bg-neutral-950 rounded-xl border border-neutral-800 p-4 font-mono text-xs overflow-x-auto text-emerald-300">
                    <button
                      onClick={() => {
                        const code = currentUnit.codeSnippets?.[activeSnippetLang] || ''
                        navigator.clipboard.writeText(code)
                        setCopiedSnippet(true)
                        setTimeout(() => setCopiedSnippet(false), 2000)
                      }}
                      className="absolute top-3 right-3 p-1.5 rounded bg-neutral-800 hover:bg-neutral-700 text-neutral-300 transition-colors"
                      title="Copy snippet"
                    >
                      {copiedSnippet ? (
                        <Check className="w-3.5 h-3.5 text-emerald-400" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                    </button>
                    <pre className="whitespace-pre">
                      {currentUnit.codeSnippets[activeSnippetLang] ||
                        `// Code snippet for ${activeSnippetLang} is under curriculum review.`}
                    </pre>
                  </div>
                </div>
              )}

              {/* Formatted I/O Formats */}
              {(currentUnit.inputFormat || currentUnit.outputFormat) && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {currentUnit.inputFormat && (
                    <div className="space-y-1.5">
                      <span className="text-[10px] font-bold text-neutral-400 uppercase tracking-wider">
                        Input Format
                      </span>
                      <div className="bg-neutral-950 p-3 rounded-xl border border-neutral-800 font-mono text-[11px] text-neutral-300 whitespace-pre-wrap">
                        {currentUnit.inputFormat}
                      </div>
                    </div>
                  )}
                  {currentUnit.outputFormat && (
                    <div className="space-y-1.5">
                      <span className="text-[10px] font-bold text-neutral-400 uppercase tracking-wider">
                        Output Format
                      </span>
                      <div className="bg-neutral-950 p-3 rounded-xl border border-neutral-800 font-mono text-[11px] text-neutral-300 whitespace-pre-wrap">
                        {currentUnit.outputFormat}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Formatted Examples */}
              {currentUnit.examples && currentUnit.examples.length > 0 && (
                <div className="space-y-2">
                  <h4 className="text-xs font-bold text-neutral-300 uppercase tracking-wider">
                    Worked Examples ({currentUnit.examples.length})
                  </h4>
                  <div className="space-y-2.5">
                    {currentUnit.examples.map((ex, i) => (
                      <div
                        key={i}
                        className="bg-neutral-950 border border-neutral-800 rounded-xl p-3.5 space-y-2"
                      >
                        <div className="text-[10px] font-bold uppercase text-neutral-500">
                          Example {i + 1}
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 font-mono text-[11px]">
                          <div className="bg-neutral-900/60 p-2.5 rounded-lg border border-neutral-850">
                            <span className="text-neutral-500 block text-[10px] font-sans font-semibold mb-1">
                              Input:
                            </span>
                            <span className="text-neutral-200 whitespace-pre-wrap">{ex.input || '(empty)'}</span>
                          </div>
                          <div className="bg-neutral-900/60 p-2.5 rounded-lg border border-neutral-850">
                            <span className="text-neutral-500 block text-[10px] font-sans font-semibold mb-1">
                              Output:
                            </span>
                            <span className="text-neutral-200 whitespace-pre-wrap">{ex.output || '(empty)'}</span>
                          </div>
                        </div>
                        {ex.explanation && (
                          <div className="text-neutral-400 text-xs pt-1 border-t border-neutral-800">
                            <span className="font-semibold text-neutral-300">Explanation: </span>
                            {ex.explanation}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Coding Questions for this Learning Unit */}
              <React.Suspense
                fallback={
                  <div className="flex flex-col items-center justify-center p-12 space-y-3">
                    <div className="w-5 h-5 border-2 border-red-500 border-t-transparent rounded-full animate-spin" />
                    <span className="text-xs text-neutral-400">Loading questions studio...</span>
                  </div>
                }
              >
                <SuperAdminQuestionsPage
                  learningUnitId={currentUnit.id}
                  isEmbedded={true}
                  unitTitle={currentUnit.title}
                />
              </React.Suspense>
            </div>

            {/* Previous Unit / Next Unit Navigation Footer */}
            <div className="p-4 px-6 border-t border-neutral-800 bg-neutral-950/70 flex items-center justify-between">
              <button
                type="button"
                onClick={handlePrevUnit}
                disabled={!hasPrevUnit}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-neutral-800 hover:bg-neutral-700 text-neutral-200 text-xs font-semibold transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Previous Unit</span>
              </button>

              <span className="text-xs text-neutral-500 font-mono">
                Unit {currentUnitIndex + 1} of {currentModule.learningUnits.length}
              </span>

              <button
                type="button"
                onClick={handleNextUnit}
                disabled={!hasNextUnit}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-neutral-800 hover:bg-neutral-700 text-neutral-200 text-xs font-semibold transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
              >
                <span>Next Unit</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      </div>
    )
  }

  // --- MAIN VIEW: Coding Topics (what students see), plus Course Modules ---
  return (
    <div className="min-h-screen bg-[#0a0a0a] text-white p-6 sm:p-8 space-y-8 select-none">
      {/* Top Header & Breadcrumbs */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-neutral-800">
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
              <h1 className="text-2xl font-extrabold text-white">
                Learn Coding Management
              </h1>
              <p className="text-xs sm:text-sm text-neutral-400 mt-0.5">
                The coding topics students see in Learn → Coding, plus question tools for course modules.
              </p>
            </div>
          </div>
        </div>

        {/* Courses Manager Shortcut */}
        <div className="flex items-center gap-2.5">
          <Link
            to="/super-admin/content/courses"
            className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-blue-600/20 hover:bg-blue-600/30 text-blue-300 border border-blue-500/30 font-semibold text-xs transition-colors shadow-sm"
          >
            <BookOpen className="w-4 h-4" />
            <span>Open Full Courses Editor</span>
          </Link>
        </div>
      </div>

      {/* KPI Stats Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        <div className="bg-neutral-900/80 border border-neutral-800 rounded-xl p-4">
          <span className="text-[11px] font-bold uppercase tracking-wider text-neutral-400">Coding Topics</span>
          <div className="text-2xl font-black text-emerald-400 mt-1">{getAllLearnTopics().length} Topics</div>
          <span className="text-[11px] text-neutral-400">Learn → Coding</span>
        </div>
        <div className="bg-neutral-900/80 border border-neutral-800 rounded-xl p-4">
          <span className="text-[11px] font-bold uppercase tracking-wider text-neutral-400">Topic Problems</span>
          <div className="text-2xl font-black text-white mt-1">{getAllLearnQuestions().length} Problems</div>
          <span className="text-[11px] text-neutral-400">Learn → Coding</span>
        </div>
        <div className="bg-neutral-900/80 border border-neutral-800 rounded-xl p-4">
          <span className="text-[11px] font-bold uppercase tracking-wider text-neutral-400">Course Modules</span>
          <div className="text-2xl font-black text-blue-400 mt-1">{activeModules.length} Modules</div>
          <span className="text-[11px] text-neutral-400">Learn → Courses</span>
        </div>
        <div className="bg-neutral-900/80 border border-neutral-800 rounded-xl p-4">
          <span className="text-[11px] font-bold uppercase tracking-wider text-neutral-400">Learning Units</span>
          <div className="text-2xl font-black text-amber-400 mt-1">{totalCurriculumUnits} Units</div>
          <span className="text-[11px] text-neutral-400">Learn → Courses</span>
        </div>
      </div>

      {/* Filter and Group Switcher Toolbar */}
      <div className="flex flex-col sm:flex-row items-center justify-between gap-3 bg-neutral-900/60 p-3 rounded-xl border border-neutral-800">
        <div className="flex flex-wrap items-center gap-1.5 w-full sm:w-auto">
          <button
            type="button"
            aria-pressed={activeGroup === 'topics'}
            onClick={() => setActiveGroup('topics')}
            className={cn(
              'px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors',
              activeGroup === 'topics'
                ? 'bg-emerald-600/30 text-emerald-300 border border-emerald-500/40'
                : 'text-neutral-400 hover:text-white'
            )}
          >
            Coding Topics ({getAllLearnTopics().length})
          </button>
          <button
            type="button"
            aria-pressed={activeGroup === 'curriculum'}
            onClick={() => setActiveGroup('curriculum')}
            className={cn(
              'px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors',
              activeGroup === 'curriculum'
                ? 'bg-blue-600/30 text-blue-300 border border-blue-500/40'
                : 'text-neutral-400 hover:text-white'
            )}
          >
            Course Modules ({activeModules.length})
          </button>
        </div>

        <div className="relative w-full sm:w-80">
          <Search aria-hidden="true" className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            id="learn-coding-search"
            name="learn-coding-search"
            type="search"
            aria-label="Search topics or modules"
            placeholder="Search topics or modules..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pl-9 pr-4 py-2 bg-neutral-950 border border-neutral-800 rounded-lg text-xs text-white placeholder-neutral-500 focus:outline-none focus:border-emerald-500"
          />
        </div>
      </div>

      {/* ─── CODING TOPICS (same source as the student page) ─── */}
      {activeGroup === 'topics' && (
        <LearnCodingTopicsGrid
          searchQuery={searchQuery}
          onSelectTopic={(topicSlug) => navigate(`${LEARN_CODING_ROUTE}/${topicSlug}`)}
        />
      )}

      {/* ─── COURSE MODULES ─── */}
      {activeGroup === 'curriculum' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between pt-2">
            <div className="flex items-center gap-2">
              <div>
                <h2 className="text-lg font-bold text-white">Course Modules</h2>
                <span className="text-xs text-neutral-400">
                  Shown to students in Learn → Courses. Open a module to manage each unit's questions.
                </span>
              </div>
            </div>
            <span className="text-xs text-neutral-500 bg-neutral-900 px-2.5 py-1 rounded-full border border-neutral-800 hidden sm:inline">
              {filteredModules.length} Modules • {totalCurriculumUnits} Units
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {filteredModules.map((mod) => {
              return (
                <div
                  key={mod.order}
                  className="bg-neutral-900/90 border border-neutral-800 hover:border-emerald-500/40 rounded-2xl p-5 flex flex-col justify-between transition-all duration-200 shadow-md group"
                >
                  <div className="space-y-3">
                    {/* Header */}
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2.5">
                        <span className="w-7 h-7 rounded-lg bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center text-xs font-mono font-bold text-emerald-400">
                          {mod.order}
                        </span>
                        <h3 className="text-base font-bold text-white group-hover:text-emerald-400 transition-colors">
                          {mod.title}
                        </h3>
                      </div>

                      <span className="text-xs font-mono font-bold text-neutral-400 bg-neutral-950 px-2.5 py-0.5 rounded-full border border-neutral-800">
                        {mod.learningUnits.length} Units
                      </span>
                    </div>

                    {/* Description */}
                    {mod.description && (
                      <p className="text-xs text-neutral-400 line-clamp-2 leading-relaxed">
                        {mod.description}
                      </p>
                    )}

                    {/* Quick Unit Previews (first 3) */}
                    <div className="space-y-1 pt-1">
                      {mod.learningUnits.slice(0, 3).map((u) => (
                        <div
                          key={u.order}
                          className="text-[11px] text-neutral-400 flex items-center gap-2"
                        >
                          <span className="text-neutral-600 font-mono">
                            {mod.order}.{u.order}
                          </span>
                          <span className="truncate">{u.title}</span>
                        </div>
                      ))}
                      {mod.learningUnits.length > 3 && (
                        <div className="text-[10px] text-neutral-500 italic pl-6">
                          + {mod.learningUnits.length - 3} more learning units...
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Actions */}
                  <div className="pt-4 mt-4 border-t border-neutral-800/80 flex items-center justify-between">
                    <span className="text-[11px] text-neutral-500 font-mono">
                      Multilingual Snippets
                    </span>

                    <button
                      type="button"
                      onClick={() => {
                        setSelectedModuleOrder(mod.order)
                        setSelectedUnitOrder(1)
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-300 border border-emerald-500/30 text-xs font-semibold transition-colors"
                    >
                      <span>Explore & View Units</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
}
