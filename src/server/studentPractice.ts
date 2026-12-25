import { supabaseServer, hasPrivilegedServerKey } from './feedbackAuth'
import { loadQuestionContent } from './questionContent'
import { isOpenToStudents } from './practiceVisibility'
import { isPracticeArchiveEnabled } from '../lib/featureFlags'
import {
  findBuiltInProblem,
  getBuiltInCatalog,
  isBuiltInPracticeSlug,
  toBuiltInDetail,
  toCatalogProblem,
  type CatalogBelt,
  type CatalogProblemDetail,
  type PracticeCatalog,
} from '../lib/builtInPractice'

/**
 * What students see on the Practice pages. The database decides: its text, tests and order are used, and a question it holds
 * but keeps closed is not shown. A built-in question the database does not hold at all is still shown, exactly as the judge
 * still runs it, so a partly imported database never makes questions disappear.
 */

const PAGE_SIZE = 1000 // the most rows Supabase returns for one request
const LIST_COLUMNS =
  'id, slug, title, description, inputFormat, outputFormat, explanation, difficulty, order, beltId, learningUnitId, canonicalProblemId, isActive, status'

export function canReadPracticeDatabase(): boolean {
  return hasPrivilegedServerKey() || Boolean((supabaseServer as any)?.__isMocked)
}

async function readAllProblems(): Promise<any[]> {
  const rows: any[] = []
  for (;;) {
    const { data, error, count } = await supabaseServer
      .from('Problem')
      .select(LIST_COLUMNS, { count: 'exact' })
      .order('id', { ascending: true })
      .range(rows.length, rows.length + PAGE_SIZE - 1)
    if (error) throw error
    rows.push(...(data || []))
    if (!data || data.length === 0 || rows.length >= (count ?? Infinity)) return rows
  }
}

async function readBelts(): Promise<{ belts: CatalogBelt[]; orderOf: (row: any) => number | undefined }> {
  const { data, error } = await supabaseServer.from('Belt').select('id, order, name, title, description, color')
  if (error) throw error
  const orderById = new Map<string, number>()
  const belts = new Map<number, CatalogBelt>()
  for (const b of getBuiltInCatalog().belts) {
    orderById.set(`belt-${b.order}`, b.order)
    belts.set(b.order, { ...b, problems: [] })
  }
  for (const b of data || []) {
    orderById.set(String(b.id), b.order)
    const builtIn = belts.get(b.order)
    belts.set(b.order, {
      order: b.order,
      name: b.name || builtIn?.name || `Belt ${b.order}`,
      title: b.title || builtIn?.title || '',
      description: b.description || '',
      color: b.color || builtIn?.color || '#10B981',
      problems: [],
    })
  }
  return {
    belts: [...belts.values()].sort((a, b) => a.order - b.order),
    orderOf: (row) => orderById.get(String(row.beltId)) ?? findBuiltInProblem(row.slug)?.beltOrder,
  }
}

/** Learn questions and questions without a belt are not Practice questions; submissions to them earn no Practice credit. */
function isShown(row: any): boolean {
  return !row.learningUnitId && Boolean(row.beltId) && isOpenToStudents(row, isBuiltInPracticeSlug(row.slug))
}

export async function getStudentCatalog(): Promise<PracticeCatalog> {
  const [rows, { belts, orderOf }] = await Promise.all([readAllProblems(), readBelts()])
  const beltByOrder = new Map(belts.map((b) => [b.order, b]))
  const stored = new Set<string>()

  for (const row of rows) {
    stored.add(row.slug)
    stored.add(row.id)
    if (!isShown(row)) continue
    beltByOrder.get(orderOf(row) as number)?.problems.push(toCatalogProblem(row))
  }
  for (const builtIn of getBuiltInCatalog().belts) {
    const missing = builtIn.problems.filter((p) => !stored.has(p.slug) && !stored.has(p.id))
    beltByOrder.get(builtIn.order)?.problems.push(...missing)
  }
  for (const belt of belts) belt.problems.sort((a, b) => a.order - b.order || a.slug.localeCompare(b.slug))
  return { belts }
}

async function findRow(slugOrId: string): Promise<any | null> {
  for (const column of ['slug', 'id']) {
    const { data, error } = await supabaseServer.from('Problem').select('*').eq(column, slugOrId).maybeSingle()
    if (error) throw error
    if (data) return data
  }
  return null
}

/** One question, or null when students cannot open it. Throws when the database cannot be read. */
export async function getStudentProblem(slugOrId: string, followCanonical = true): Promise<CatalogProblemDetail | null> {
  const builtIn = findBuiltInProblem(slugOrId)
  let row = await findRow(slugOrId)
  if (!row && builtIn && builtIn.problem.slug !== slugOrId) row = await findRow(builtIn.problem.slug)

  const isClosed = row ? !isShown(row) : !builtIn || (isPracticeArchiveEnabled() && builtIn.problem.isActive === false)
  if (isClosed) {
    // Once the practice archive is on, links to an archived duplicate lead to the question that replaced it.
    const canonicalId = (row || builtIn?.problem)?.canonicalProblemId
    return followCanonical && canonicalId && isPracticeArchiveEnabled() ? getStudentProblem(canonicalId, false) : null
  }
  if (!row) return toBuiltInDetail(builtIn!)

  const [content, { orderOf }] = await Promise.all([loadQuestionContent(row), readBelts()])
  const beltOrder = orderOf(row)
  if (beltOrder === undefined) return null

  const stored = content.testCases.map((tc: any) =>
    tc.isHidden
      ? { testIndex: tc.displayOrder, isHidden: true }
      : { testIndex: tc.displayOrder, isHidden: false, input: tc.input, expectedOutput: tc.expectedOutput }
  )
  const ownBuiltIn = findBuiltInProblem(row.slug)
  return {
    ...toCatalogProblem(row),
    beltOrder,
    exampleExplanation: row.exampleExplanation || undefined,
    examples: content.examples.map((ex: any) => ({
      input: ex.input ?? '',
      output: ex.output ?? ex.expectedOutput ?? '',
      explanation: ex.explanation || undefined,
    })),
    starterCodes: content.starterCodes,
    // Stored without tests: the judge then uses the built-in tests of the same question.
    testCases: stored.length > 0 ? stored : ownBuiltIn ? toBuiltInDetail(ownBuiltIn).testCases : [],
  }
}
