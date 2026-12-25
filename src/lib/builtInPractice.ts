import problemsData from '../data/problems.json'
import { isPracticeArchiveEnabled } from './featureFlags'

/** The practice catalogue as students see it. Shared by the API, which builds it, and the pages, which show it. */
export interface CatalogProblem {
  id: string
  slug: string
  title: string
  description: string
  inputFormat: string
  outputFormat: string
  explanation?: string
  difficulty: string
  order: number
}

export interface CatalogBelt {
  order: number
  name: string
  title: string
  description: string
  color: string
  problems: CatalogProblem[]
}

export interface PracticeCatalog {
  belts: CatalogBelt[]
}

/** Hidden tests are listed by number only; their input and expected output never leave the server. */
export interface CatalogTestCase {
  testIndex: number
  isHidden: boolean
  input?: string
  expectedOutput?: string
}

export interface CatalogProblemDetail extends CatalogProblem {
  beltOrder: number
  exampleExplanation?: string
  examples: Array<{ input: string; output: string; explanation?: string }>
  starterCodes: Record<string, string>
  testCases: CatalogTestCase[]
}

const BUILT_IN_BELTS = problemsData as any[]
type BuiltInEntry = { problem: any; beltOrder: number }

// Built on first use, so API files that never look a question up are not bundled with the whole question bank.
let index: { bySlug: Map<string, BuiltInEntry>; byOtherId: Map<string, BuiltInEntry> } | null = null
function getIndex() {
  if (index) return index
  const bySlug = new Map<string, BuiltInEntry>()
  const byOtherId = new Map<string, BuiltInEntry>()
  for (const belt of BUILT_IN_BELTS) {
    for (const problem of belt.problems) {
      const entry = { problem, beltOrder: belt.order }
      bySlug.set(problem.slug, entry)
      for (const id of [problem.id, problem.legacySlug]) if (id) byOtherId.set(id, entry)
    }
  }
  return (index = { bySlug, byOtherId })
}

export function isBuiltInPracticeSlug(slug: string): boolean {
  return getIndex().bySlug.has(slug)
}

export function findBuiltInProblem(slugOrId: string): BuiltInEntry | null {
  const { bySlug, byOtherId } = getIndex()
  return bySlug.get(slugOrId) || byOtherId.get(slugOrId) || null
}

export function toCatalogProblem(p: any): CatalogProblem {
  return {
    id: p.id,
    slug: p.slug,
    title: p.title,
    description: p.description || '',
    inputFormat: p.inputFormat || '',
    outputFormat: p.outputFormat || '',
    explanation: p.explanation || undefined,
    difficulty: p.difficulty,
    order: p.order,
  }
}

export function toBuiltInDetail({ problem, beltOrder }: BuiltInEntry): CatalogProblemDetail {
  return {
    ...toCatalogProblem(problem),
    beltOrder,
    exampleExplanation: problem.exampleExplanation || undefined,
    examples: problem.examples || [],
    starterCodes: problem.starterCodes || {},
    testCases: (problem.testCases || []).map((tc: any, i: number) =>
      tc.isHidden
        ? { testIndex: tc.testIndex || i + 1, isHidden: true }
        : { testIndex: tc.testIndex || i + 1, isHidden: false, input: tc.input || '', expectedOutput: tc.expectedOutput || '' }
    ),
  }
}

export function getBuiltInCatalog(): PracticeCatalog {
  const archiveEnabled = isPracticeArchiveEnabled()
  return {
    belts: BUILT_IN_BELTS.map((b) => ({
      order: b.order,
      name: b.name,
      title: b.title,
      description: b.description || '',
      color: b.color,
      problems: b.problems.filter((p: any) => !archiveEnabled || p.isActive !== false).map(toCatalogProblem),
    })),
  }
}
