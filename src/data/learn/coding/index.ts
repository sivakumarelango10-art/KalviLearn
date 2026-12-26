import type { LearnQuestion, LearnQuestionSummary } from './types'

import { getLearnQuestionsByTopic, QUESTIONS_BY_TOPIC } from './questionBank'

const ALL_QUESTIONS: LearnQuestion[] = Object.values(QUESTIONS_BY_TOPIC).flat()

const QUESTION_BY_TOPIC_AND_SLUG = new Map<string, LearnQuestion>()
const QUESTION_BY_SLUG_ONLY = new Map<string, LearnQuestion>()
const QUESTION_BY_NAMESPACED_ID = new Map<string, LearnQuestion>()

for (const q of ALL_QUESTIONS) {
  QUESTION_BY_TOPIC_AND_SLUG.set(`${q.topicSlug.toLowerCase()}:${q.slug.toLowerCase()}`, q)
  // Bare slug lookup (for redirects and fallback resolution)
  if (!QUESTION_BY_SLUG_ONLY.has(q.slug.toLowerCase())) {
    QUESTION_BY_SLUG_ONLY.set(q.slug.toLowerCase(), q)
  }
  QUESTION_BY_NAMESPACED_ID.set(q.id.toLowerCase(), q)
}

export * from './topics'
export * from './types'

export function getAllLearnQuestions(): LearnQuestion[] {
  return ALL_QUESTIONS
}

export { getLearnQuestionsByTopic }

export function getLearnQuestionSummariesByTopic(topicSlug?: string): LearnQuestionSummary[] {
  const qs = getLearnQuestionsByTopic(topicSlug)
  return qs.map((q) => ({
    id: q.id,
    slug: q.slug,
    topicId: q.topicId,
    topicSlug: q.topicSlug,
    topicTitle: q.topicTitle,
    title: q.title,
    order: q.order,
    preview: q.problemStatement ? q.problemStatement.slice(0, 140) + '...' : '',
    difficulty: q.difficulty,
  }))
}

export function getLearnQuestion(topicSlug?: string, questionSlug?: string): LearnQuestion | undefined {
  if (!topicSlug || !questionSlug) return undefined
  return QUESTION_BY_TOPIC_AND_SLUG.get(`${topicSlug.toLowerCase()}:${questionSlug.toLowerCase()}`)
}

export function findLearnQuestionBySlug(questionSlug?: string): LearnQuestion | undefined {
  if (!questionSlug) return undefined
  const cleaned = questionSlug.replace(/^learn:/i, '')
  // Check if it includes topic
  if (cleaned.includes(':')) {
    const parts = cleaned.split(':')
    return getLearnQuestion(parts[0], parts[1])
  }
  return QUESTION_BY_SLUG_ONLY.get(cleaned.toLowerCase())
}

import redirectsData from './redirects.json'

export interface LearnRedirect {
  originalId: string
  originalSlug: string
  targetSource: string
  targetId: string
  targetTitle: string
  targetUrl: string
  targetSolveUrl: string
}

export function getLearnRedirect(slug?: string): LearnRedirect | undefined {
  if (!slug) return undefined
  const cleaned = slug.toLowerCase().replace(/^(learn:|coding-)/i, '')
  return (redirectsData as Record<string, LearnRedirect>)[cleaned]
}

export function isLearnQuestionSlug(slug?: string): boolean {
  if (!slug) return false
  return QUESTION_BY_SLUG_ONLY.has(slug.toLowerCase())
}

export const JAVA_CPP_SUPPORTED_TOPICS: ReadonlySet<string> = new Set<string>([
  'variables-data-types',
  'basic-arithmetic-operations',
  'conditionals-control-flow',
  'loops',
  'nested-loops',
  'functions',
  'arrays-1d-lists',
  'strings-as-arrays',
  'linear-search',
  'binary-search',
  'two-pointers',
  'recursion',
])

export const CPP_ONLY_EXTRA_TOPICS: ReadonlySet<string> = new Set<string>([
  'dsa-algorithms',
])

export function getQuestionSupportedLanguages(
  questionOrSlug?: string | LearnQuestion
): ('python' | 'nodejs' | 'java' | 'cpp')[] {
  if (!questionOrSlug) return ['python', 'nodejs']

  let q: LearnQuestion | undefined
  if (typeof questionOrSlug === 'object') {
    q = questionOrSlug
  } else {
    q = findLearnQuestionBySlug(questionOrSlug)
  }

  if (q?.languages && q.languages.length > 0) {
    return q.languages
  }

  if (q?.isPythonOnly) {
    return ['python']
  }

  return ['python']
}

export function formatLanguageBadge(
  languages?: ('python' | 'nodejs' | 'java' | 'cpp')[]
): string {
  if (!languages || languages.length === 0) return 'Python only'
  if (languages.length >= 4) return 'All languages'
  if (languages.length === 1 && languages[0] === 'python') return 'Python only'

  const map: Record<string, string> = {
    python: 'Python',
    nodejs: 'JS',
    java: 'Java',
    cpp: 'C++',
  }
  return languages.map((l) => map[l] || l).join(' · ')
}

export function formatAvailableLanguagesLine(
  languages?: ('python' | 'nodejs' | 'java' | 'cpp')[]
): string {
  if (!languages || languages.length === 0) return 'Python only'
  if (languages.length === 1 && languages[0] === 'python') return 'Python only'

  const map: Record<string, string> = {
    python: 'Python',
    nodejs: 'JavaScript',
    java: 'Java',
    cpp: 'C++',
  }
  return languages.map((l) => map[l] || l).join(', ')
}

export function formatAvailableLanguagesCompact(
  languages?: ('python' | 'nodejs' | 'java' | 'cpp')[]
): string {
  if (!languages || languages.length === 0) return 'Python only'
  if (languages.length >= 4) return 'All languages'
  if (languages.length === 1 && languages[0] === 'python') return 'Python only'

  const map: Record<string, string> = {
    python: 'Python',
    nodejs: 'JS',
    java: 'Java',
    cpp: 'C++',
  }
  return languages.map((l) => map[l] || l).join(' · ')
}



