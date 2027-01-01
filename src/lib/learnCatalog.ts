import { getAllLearnQuestions, getLearnQuestion, getQuestionSupportedLanguages } from '../data/learn/coding'
import type { LearnQuestion } from '../data/learn/coding/types'
import type { LearnQuestionCard, StoredLearnCatalog } from './learnQuestions'
import { fetchStudentView } from './studentView'

/**
 * Loads the Learn questions managed in Content Studio. Built-in questions the database does not hold yet are added, and
 * when the server cannot answer the built-in questions are used on their own, so Learn keeps working.
 */

/** Questions by topic slug, in the order students see them. */
export type LearnCatalog = Record<string, LearnQuestionCard[]>

export type LearnAnswer = { kind: 'ok'; question: LearnQuestion } | { kind: 'missing' } | { kind: 'unavailable' }

const FRESH_MS = 60_000

let catalogEntry: { catalog: LearnCatalog; timestamp: number } | null = null
let catalogRequest: Promise<LearnCatalog | null> | null = null
const questionEntries = new Map<string, { question: LearnQuestion; timestamp: number }>()

const isFresh = (entry?: { timestamp: number } | null): boolean => !!entry && Date.now() - entry.timestamp < FRESH_MS
const keyOf = (topicSlug: string, slug: string): string => `${topicSlug}:${slug}`.toLowerCase()

export function clearLearnCatalogCache(): void {
  catalogEntry = null
  catalogRequest = null
  questionEntries.clear()
}

export function mergeLearnCatalog(stored: StoredLearnCatalog): LearnCatalog {
  const replaced = new Set([...stored.questions.map((q) => q.slug), ...stored.closed])
  const builtIn = getAllLearnQuestions().filter((q) => !replaced.has(q.slug)) as unknown as LearnQuestionCard[]
  const catalog: LearnCatalog = {}
  for (const question of [...stored.questions, ...builtIn]) (catalog[question.topicSlug] ??= []).push(question)
  for (const questions of Object.values(catalog)) questions.sort((a, b) => a.order - b.order || a.slug.localeCompare(b.slug))
  return catalog
}

/** The catalogue already loaded from the database, or the built-in one. Never waits. */
export function getKnownLearnCatalog(): LearnCatalog {
  return catalogEntry?.catalog || mergeLearnCatalog({ questions: [], closed: [] })
}

/** The catalogue from the database, or null when it cannot be reached. */
export function loadLearnCatalog(): Promise<LearnCatalog | null> {
  if (isFresh(catalogEntry)) return Promise.resolve(catalogEntry!.catalog)
  if (!catalogRequest) {
    const current = fetchStudentView('learn').then((answer) => {
      if (catalogRequest === current) catalogRequest = null
      const data = answer?.status === 200 && answer.body?.success ? answer.body.data : null
      if (!Array.isArray(data?.questions) || !Array.isArray(data?.closed)) return null
      const catalog = mergeLearnCatalog(data)
      catalogEntry = { catalog, timestamp: Date.now() }
      return catalog
    })
    catalogRequest = current
  }
  return catalogRequest
}

export function getKnownLearnQuestion(topicSlug: string, slug: string): LearnQuestion | null {
  const entry = questionEntries.get(keyOf(topicSlug, slug))
  return isFresh(entry) ? entry!.question : null
}

/** Adds what only the built-in version of a question knows. */
function completeStoredQuestion(stored: LearnQuestion, builtIn?: LearnQuestion): LearnQuestion {
  const isPythonOnly = Boolean(builtIn?.isPythonOnly) && getQuestionSupportedLanguages(stored).join() === 'python'
  return {
    ...stored,
    ...(isPythonOnly && { isPythonOnly, pythonOnlyNote: builtIn!.pythonOnlyNote }),
    // Stored without tests: the judge uses the built-in tests of the same question.
    ...(stored.testCaseMeta.totalCount === 0 &&
      builtIn && { visibleTests: builtIn.visibleTests, testCaseMeta: builtIn.testCaseMeta }),
  }
}

export async function loadLearnQuestion(topicSlug: string, slug: string): Promise<LearnAnswer> {
  const known = getKnownLearnQuestion(topicSlug, slug)
  if (known) return { kind: 'ok', question: known }

  const builtIn = getLearnQuestion(topicSlug, slug)
  const answer = await fetchStudentView(`learn&topic=${encodeURIComponent(topicSlug)}&slug=${encodeURIComponent(slug)}`)
  if ((answer?.status === 404 || answer?.status === 400) && answer.body?.success === false) return { kind: 'missing' }
  const data = answer?.status === 200 && answer.body?.success ? answer.body.data : null
  if (data?.slug && Array.isArray(data.visibleTests)) {
    const question = completeStoredQuestion(data, builtIn)
    questionEntries.set(keyOf(topicSlug, slug), { question, timestamp: Date.now() })
    return { kind: 'ok', question }
  }
  return builtIn ? { kind: 'ok', question: builtIn } : { kind: 'unavailable' }
}
