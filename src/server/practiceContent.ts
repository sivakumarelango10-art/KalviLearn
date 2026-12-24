import { supabaseServer } from './feedbackAuth'

/**
 * Practice content that admins have changed in the database.
 *
 * The 10 belts and 500 problems ship with the app. The database holds a copy of them that may be old or partly
 * archived, so a row only counts once an admin or content manager has saved it (`updatedBy` is set). Those rows are
 * layered on top of the shipped content for students (GET /api/practice) and for the judge (testRepository).
 */

export interface PracticeCase {
  testIndex: number
  input: string
  expectedOutput: string
  isHidden: boolean
}

export interface PracticeQuestion {
  slug: string
  beltOrder: number
  order: number
  title: string
  difficulty: string
  subdivision: string
  description: string
  inputFormat: string
  outputFormat: string
  constraints: string
  examples: Array<{ input: string; output: string; explanation?: string }>
  starterCodes: Record<string, string>
  /** False if only the status was ever changed: a shipped problem then keeps its shipped content. */
  isEdited: boolean
  /** Visible cases carry input/output. Hidden cases are listed by index only. */
  testCases: Array<{ testIndex: number; isHidden: boolean; input?: string; expectedOutput?: string }>
}

export interface PracticeOverlay {
  questions: PracticeQuestion[]
  /** Questions an admin has unpublished or archived. */
  hiddenSlugs: string[]
  belts: Array<{ order: number; title?: string; description?: string; color?: string }>
}

const TTL_MS = 15_000
const DB_TIMEOUT_MS = 4_000
/** After a failed lookup, shipped problems skip the database this long, so an outage does not slow down every Run. */
const DB_RETRY_MS = 15_000
const PAGE_SIZE = 1000
const BELT_FIELDS = ['title', 'description', 'color'] as const

interface Cached<T> {
  at: number
  value: T
}
const questionCache = new Map<string, Cached<DbLookup>>()
let dbFailedAt = 0
let overlayCache: Cached<PracticeOverlay> | null = null
let overlayInFlight: Promise<PracticeOverlay> | null = null

export function resetPracticeContentCache(): void {
  questionCache.clear()
  dbFailedAt = 0
  overlayCache = null
  overlayInFlight = null
}

function withTimeout<T>(work: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout>
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('Practice content lookup timed out')), DB_TIMEOUT_MS)
  })
  return Promise.race([work, timeout]).finally(() => clearTimeout(timer))
}

/** Visible cases first, numbered 1..n, so the student page and the judge always agree on case numbers. */
function toCases(rows: any[]): PracticeCase[] {
  const position = (r: any) => Number(r.displayOrder ?? r.testIndex ?? 0)
  return [...rows]
    .sort((a, b) => Number(Boolean(a.isHidden)) - Number(Boolean(b.isHidden)) || position(a) - position(b))
    .map((r, i) => ({
      testIndex: i + 1,
      input: r.input ?? '',
      expectedOutput: r.expectedOutput ?? '',
      isHidden: Boolean(r.isHidden),
    }))
}

const upper = (value: unknown) => String(value ?? '').toUpperCase()

export function isPublished(row: any): boolean {
  return row.isActive !== false && (!row.status || upper(row.status) === 'PUBLISHED')
}

/** A published question whose latest edit is still waiting for approval, or was rejected. */
export function hasUnapprovedEdit(row: any): boolean {
  return !row.learningUnitId && ['PENDING_REVIEW', 'REJECTED'].includes(upper(row.approvalStatus))
}

/**
 * Which questions had their content saved: that always writes a revision, a status change alone does not.
 * Without one, the row of a shipped problem still holds whatever copy was seeded, which may be out of date.
 */
async function findEditedIds(problemIds: string[]): Promise<Set<string>> {
  const edited = new Set<string>()
  for (const ids of chunks(problemIds)) {
    const rows = await fetchAll(() =>
      supabaseServer.from('ProblemRevision').select('id, problemId').in('problemId', ids).order('id', { ascending: true })
    )
    for (const row of rows) edited.add(row.problemId)
  }
  return edited
}

/** Newest saved version that was published and approved. */
async function loadApprovedVersion(problemId: string): Promise<{ row: any; cases: PracticeCase[] } | null> {
  const { data, error } = await supabaseServer
    .from('ProblemRevision')
    .select('version, snapshot')
    .eq('problemId', problemId)
    .order('version', { ascending: false })
  if (error) throw error
  for (const { snapshot } of data || []) {
    const row = snapshot?.problem
    const cases = toCases(Array.isArray(snapshot?.testCases) ? snapshot.testCases : [])
    if (row && cases.length > 0 && isPublished(row) && !hasUnapprovedEdit(row)) {
      return {
        row: {
          ...row,
          examples: row.examples || snapshot.examples,
          starterCodes: row.starterCodes || snapshot.starterCodes,
        },
        cases,
      }
    }
  }
  return null
}

// ─── Judge: one question ─────────────────────────────────────────────────────

export type DbLookup =
  /** Students see this database version. */
  | { state: 'live'; slug: string; title: string; isPractice: boolean; testCases: PracticeCase[] }
  /** Exists but is a draft, archived, or not approved yet. */
  | { state: 'hidden' }
  /** No row, or a copy of a shipped problem that nobody has edited. */
  | { state: 'none' }
  /** The database could not be read. */
  | { state: 'error' }

async function queryQuestion(idOrSlug: string, isBuiltIn: boolean): Promise<DbLookup> {
  const columns = 'id, slug, title, isActive, status, approvalStatus, learningUnitId, updatedBy'
  let { data: row, error } = await supabaseServer.from('Problem').select(columns).eq('slug', idOrSlug).maybeSingle()
  if (error) throw error
  if (!row) {
    ;({ data: row, error } = await supabaseServer.from('Problem').select(columns).eq('id', idOrSlug).maybeSingle())
    if (error) throw error
  }
  if (!row || (isBuiltIn && !row.updatedBy)) return { state: 'none' }
  if (!isPublished(row)) return { state: 'hidden' }

  const base = { state: 'live' as const, slug: row.slug, isPractice: !row.learningUnitId }
  if (hasUnapprovedEdit(row)) {
    const approved = await loadApprovedVersion(row.id)
    if (approved) return { ...base, title: approved.row.title, testCases: approved.cases }
    return { state: isBuiltIn ? 'none' : 'hidden' }
  }
  if (isBuiltIn && (await findEditedIds([row.id])).size === 0) return { state: 'none' }

  const { data: cases, error: casesError } = await supabaseServer
    .from('ProblemTestCase')
    .select('displayOrder, input, expectedOutput, isHidden')
    .eq('problemId', row.id)
  if (casesError) throw casesError
  let testCases = toCases(cases || [])
  if (testCases.length === 0) {
    const { data: legacy, error: legacyError } = await supabaseServer
      .from('TestCase')
      .select('testIndex, input, expectedOutput, isHidden')
      .eq('problemId', row.id)
    if (legacyError) throw legacyError
    testCases = toCases(legacy || [])
  }
  return testCases.length > 0 ? { ...base, title: row.title, testCases } : { state: 'none' }
}

/** What the database says about one question. Never throws; results are reused for a few seconds. */
export async function lookupDbQuestion(idOrSlug: string, isBuiltIn: boolean): Promise<DbLookup> {
  const cached = questionCache.get(idOrSlug)
  if (cached && Date.now() - cached.at < TTL_MS) return cached.value
  if (isBuiltIn && Date.now() - dbFailedAt < DB_RETRY_MS) return cached?.value ?? { state: 'error' }
  let value: DbLookup
  try {
    value = await withTimeout(queryQuestion(idOrSlug, isBuiltIn))
    dbFailedAt = 0
  } catch (err) {
    console.warn(`[practice] lookup failed for "${idOrSlug}":`, err instanceof Error ? err.message : err)
    dbFailedAt = Date.now()
    // An older answer is better than grading an edited question against its original tests.
    value = cached?.value ?? { state: 'error' }
  }
  if (questionCache.size > 2000) questionCache.clear()
  questionCache.set(idOrSlug, { at: Date.now(), value })
  return value
}

// ─── Students: everything that differs from the shipped content ──────────────

/** Keeps `in (...)` filters short enough for a request URL. */
function chunks(ids: string[]): string[][] {
  return Array.from({ length: Math.ceil(ids.length / 100) }, (_, i) => ids.slice(i * 100, (i + 1) * 100))
}

async function fetchAll(query: () => any): Promise<any[]> {
  const rows: any[] = []
  for (;;) {
    const { data, error } = await query().range(rows.length, rows.length + PAGE_SIZE - 1)
    if (error) throw error
    rows.push(...(data || []))
    if (!data || data.length < PAGE_SIZE) return rows
  }
}

async function fetchCases(table: 'ProblemTestCase' | 'TestCase', orderColumn: string, problemIds: string[]) {
  const byProblem = new Map<string, any[]>()
  for (const ids of chunks(problemIds)) {
    const rows = await fetchAll(() =>
      supabaseServer
        .from(table)
        .select(`id, problemId, ${orderColumn}, input, expectedOutput, isHidden`)
        .in('problemId', ids)
        .order('id', { ascending: true })
    )
    for (const row of rows) byProblem.set(row.problemId, [...(byProblem.get(row.problemId) || []), row])
  }
  return byProblem
}

/** Belt fields that an admin has saved, with their current values. */
async function loadEditedBelts(belts: any[]): Promise<PracticeOverlay['belts']> {
  const edits = await fetchAll(() =>
    supabaseServer
      .from('admin_audit_logs')
      .select('id, target_id, details')
      .eq('action', 'UPDATE_BELT')
      .eq('status', 'SUCCESS')
      .order('id', { ascending: true })
  )
  return belts
    .filter((b) => b.order >= 1 && b.order <= 10)
    .map((belt) => {
      const saved = edits.filter((e) => e.target_id === String(belt.id) || e.target_id === String(belt.order))
      const fields = BELT_FIELDS.filter((f) => belt[f] && saved.some((e) => e.details && f in e.details))
      return { order: belt.order, ...Object.fromEntries(fields.map((f) => [f, belt[f]])) }
    })
    .filter((belt) => Object.keys(belt).length > 1)
}

function toStudentQuestion(row: any, beltOrder: number, cases: PracticeCase[], isEdited = true): PracticeQuestion {
  return {
    slug: row.slug,
    beltOrder,
    isEdited,
    order: Number(row.order) || 0,
    title: row.title || '',
    difficulty: row.difficulty || 'Easy',
    subdivision: row.subdivision || 'General',
    description: row.description || '',
    inputFormat: row.inputFormat || '',
    outputFormat: row.outputFormat || '',
    constraints: row.explanation || '',
    examples: (Array.isArray(row.examples) ? row.examples : []).map((e: any) => ({
      input: e.input || '',
      output: e.output || e.expectedOutput || '',
      explanation: e.explanation || undefined,
    })),
    starterCodes: row.starterCodes && typeof row.starterCodes === 'object' ? row.starterCodes : {},
    testCases: cases.map((c) =>
      c.isHidden
        ? { testIndex: c.testIndex, isHidden: true }
        : { testIndex: c.testIndex, isHidden: false, input: c.input, expectedOutput: c.expectedOutput }
    ),
  }
}

async function queryOverlay(): Promise<PracticeOverlay> {
  const [edited, beltsRes] = await Promise.all([
    fetchAll(() =>
      supabaseServer
        .from('Problem')
        .select(
          'id, slug, beltId, learningUnitId, order, title, difficulty, subdivision, description, inputFormat, outputFormat, explanation, examples, starterCodes, isActive, status, approvalStatus, updatedBy'
        )
        // SQL never matches NULL here, so this keeps only rows somebody has saved.
        .neq('updatedBy', '')
        .is('learningUnitId', null)
        .order('id', { ascending: true })
    ),
    supabaseServer.from('Belt').select('id, order, title, description, color'),
  ])
  if (beltsRes.error) throw beltsRes.error

  const beltOrders = new Map<string, number>((beltsRes.data || []).map((b: any) => [b.id, b.order]))
  const rows = edited.filter((r) => {
    const order = beltOrders.get(r.beltId)
    return order !== undefined && order >= 1 && order <= 10
  })
  const published = rows.filter(isPublished)
  const current = published.filter((r) => !hasUnapprovedEdit(r))
  const cases = await fetchCases('ProblemTestCase', 'displayOrder', current.map((r) => r.id))
  const editedIds = await findEditedIds(current.map((r) => r.id))
  const legacyIds = current.filter((r) => !cases.has(r.id)).map((r) => r.id)
  for (const [id, list] of await fetchCases('TestCase', 'testIndex', legacyIds)) cases.set(id, list)

  // A question without any test case cannot be judged, so it is not shown (or keeps its shipped version).
  const questions = current
    .filter((r) => cases.has(r.id))
    .map((r) => toStudentQuestion(r, beltOrders.get(r.beltId)!, toCases(cases.get(r.id)!), editedIds.has(r.id)))
  for (const row of published.filter(hasUnapprovedEdit)) {
    const approved = await loadApprovedVersion(row.id)
    if (approved) {
      const beltOrder = beltOrders.get(approved.row.beltId) ?? beltOrders.get(row.beltId)!
      questions.push(toStudentQuestion({ ...approved.row, slug: row.slug }, beltOrder, approved.cases))
    }
  }

  return {
    questions,
    hiddenSlugs: rows.filter((r) => !isPublished(r)).map((r) => r.slug),
    belts: await loadEditedBelts(beltsRes.data || []),
  }
}

/** Throws when the database cannot be read and there is no earlier result to serve. */
export async function loadPracticeOverlay(): Promise<PracticeOverlay> {
  if (overlayCache && Date.now() - overlayCache.at < TTL_MS) return overlayCache.value
  overlayInFlight ??= withTimeout(queryOverlay())
    .then((value) => {
      overlayCache = { at: Date.now(), value }
      return value
    })
    .finally(() => {
      overlayInFlight = null
    })
  try {
    return await overlayInFlight
  } catch (err) {
    if (overlayCache) return overlayCache.value
    throw err
  }
}
