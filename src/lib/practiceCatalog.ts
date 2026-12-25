import { DEFAULT_STARTER_CODES, getCurriculum } from '../data/curriculum/index'
import type { LanguageBelt, LanguageCurriculum, LanguageProblem, ProgrammingLanguage } from '../data/curriculum/types'
import {
  findBuiltInProblem,
  getBuiltInCatalog,
  toBuiltInDetail,
  type CatalogBelt,
  type CatalogProblem,
  type CatalogProblemDetail,
  type PracticeCatalog,
} from './builtInPractice'

/**
 * Loads the Practice questions the server shows students. When the server cannot answer, the questions built into the app
 * are used instead, so Practice keeps working.
 */

const FRESH_MS = 60_000
const TIMEOUT_MS = 5_000

type Answer<T> = { kind: 'ok'; data: T; fromDatabase: boolean } | { kind: 'missing' } | { kind: 'unavailable' }

export type ProblemAnswer = { kind: 'ok'; problem: CatalogProblemDetail } | { kind: 'missing' } | { kind: 'unavailable' }

let catalogEntry: { catalog: PracticeCatalog; timestamp: number } | null = null
let catalogRequest: Promise<PracticeCatalog | null> | null = null
const problemEntries = new Map<string, { problem: CatalogProblemDetail; timestamp: number }>()

const isFresh = (entry?: { timestamp: number } | null): boolean => !!entry && Date.now() - entry.timestamp < FRESH_MS

export function clearPracticeCatalogCache(): void {
  catalogEntry = null
  catalogRequest = null
  problemEntries.clear()
}

async function request<T>(query: string, isValid: (data: any) => boolean): Promise<Answer<T>> {
  if (typeof window === 'undefined') return { kind: 'unavailable' }
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS)
  try {
    const res = await fetch(`/api/curriculum/practice?view=student${query}`, { signal: controller.signal })
    const body = await res.json()
    if (res.status === 404 && body?.success === false) return { kind: 'missing' }
    if (!res.ok || !body?.success || !isValid(body.data)) return { kind: 'unavailable' }
    return { kind: 'ok', data: body.data, fromDatabase: !body.fallback }
  } catch {
    return { kind: 'unavailable' }
  } finally {
    clearTimeout(timer)
  }
}

/** The catalogue already loaded from the database, or the built-in one. Never waits. */
export function getKnownPracticeCatalog(): PracticeCatalog {
  return catalogEntry?.catalog || getBuiltInCatalog()
}

/** The catalogue from the database, or null when it cannot be reached. */
export function loadPracticeCatalog(): Promise<PracticeCatalog | null> {
  if (isFresh(catalogEntry)) return Promise.resolve(catalogEntry!.catalog)
  if (!catalogRequest) {
    const current = request<PracticeCatalog>('', (d) => Array.isArray(d?.belts) && d.belts.length > 0).then((answer) => {
      if (catalogRequest === current) catalogRequest = null
      if (answer.kind !== 'ok' || !answer.fromDatabase) return null
      catalogEntry = { catalog: answer.data, timestamp: Date.now() }
      return answer.data
    })
    catalogRequest = current
  }
  return catalogRequest
}

export function getKnownPracticeProblem(slug: string): CatalogProblemDetail | null {
  const entry = problemEntries.get(slug)
  return isFresh(entry) ? entry!.problem : null
}

export async function loadPracticeProblem(slug: string): Promise<ProblemAnswer> {
  const known = getKnownPracticeProblem(slug)
  if (known) return { kind: 'ok', problem: known }
  const answer = await request<CatalogProblemDetail>(
    `&slug=${encodeURIComponent(slug)}`,
    (d) => Boolean(d?.slug) && Array.isArray(d.testCases)
  )
  if (answer.kind === 'missing') return answer
  if (answer.kind === 'ok') {
    if (answer.fromDatabase) problemEntries.set(slug, { problem: answer.data, timestamp: Date.now() })
    return { kind: 'ok', problem: answer.data }
  }
  const builtIn = findBuiltInProblem(slug)
  return builtIn ? { kind: 'ok', problem: toBuiltInDetail(builtIn) } : answer
}

// ─── The shapes the Practice pages work with ────────────────────────────────

const STARTER_KEYS: Record<ProgrammingLanguage, string[]> = {
  python: ['python'],
  java: ['java'],
  cpp: ['cpp'],
  nodejs: ['javascript', 'nodejs'],
}

function toLanguageProblem(
  problem: CatalogProblem & Partial<CatalogProblemDetail>,
  belt: CatalogBelt,
  language: ProgrammingLanguage
): LanguageProblem {
  const starterKey = STARTER_KEYS[language].find((key) => problem.starterCodes?.[key])
  return {
    id: `${language}_${problem.slug}`,
    slug: problem.slug,
    language,
    belt: belt.order,
    beltName: `${belt.name} (${belt.title})`,
    beltTitle: belt.title,
    beltColor: belt.color,
    beltDescription: belt.description,
    order: problem.order,
    title: problem.title,
    description: problem.description,
    inputFormat: problem.inputFormat,
    outputFormat: problem.outputFormat,
    explanation: problem.explanation,
    exampleExplanation: problem.exampleExplanation,
    examples: problem.examples || [],
    difficulty: problem.difficulty as LanguageProblem['difficulty'],
    xp: 50,
    starterCode: starterKey ? problem.starterCodes![starterKey] : DEFAULT_STARTER_CODES[language],
    testCases: problem.testCases || [],
  }
}

function toLanguageBelt(belt: CatalogBelt, language: ProgrammingLanguage): LanguageBelt {
  return {
    order: belt.order,
    name: `${belt.name} (${belt.title})`,
    title: belt.title,
    description: belt.description,
    color: belt.color,
    language,
    problems: belt.problems.map((p) => toLanguageProblem(p, belt, language)),
  }
}

export function toLanguageCurriculum(catalog: PracticeCatalog, language: ProgrammingLanguage): LanguageCurriculum {
  const { name, badgeName, description, monacoLanguage, runnerLanguage } = getCurriculum(language)
  const belts = catalog.belts.map((belt) => toLanguageBelt(belt, language))
  return { language, name, badgeName, description, monacoLanguage, runnerLanguage, belts }
}

/** Everything the workspace needs to open one question: its belt, its full content and the question that follows it. */
export function toWorkspaceQuestion(catalog: PracticeCatalog, detail: CatalogProblemDetail, language: ProgrammingLanguage) {
  const belt = catalog.belts.find((b) => b.order === detail.beltOrder) || catalog.belts[0]
  const slugs = catalog.belts.flatMap((b) => b.problems.map((p) => p.slug))
  const position = slugs.indexOf(detail.slug)
  return {
    belt: toLanguageBelt({ ...belt, problems: [] }, language),
    problem: toLanguageProblem(detail, belt, language),
    nextSlug: position === -1 ? null : slugs[position + 1] || null,
  }
}
