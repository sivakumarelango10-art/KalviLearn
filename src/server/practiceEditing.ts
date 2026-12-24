import problemsData from '../data/problems.json'
import { isPracticeArchiveEnabled } from '../lib/featureFlags'
import { supabaseServer } from './feedbackAuth'
import { getServerTests, isBuiltInPracticeSlug } from './judge/testRepository'
import { hasUnapprovedEdit, isPublished } from './practiceContent'

/**
 * Admin-side view of the 500 shipped practice problems.
 *
 * Until somebody saves a shipped problem, students get the version in the app and its database row is only a copy
 * that may be out of date or archived. Admins must therefore see, and start editing from, the shipped version.
 */

const shippedBySlug = new Map<string, any>(
  (problemsData as any[]).flatMap((b) => b.problems.map((p: any) => [p.slug, p] as [string, any]))
)

/** A shipped problem that nobody has edited yet. */
export function isUntouchedBuiltIn(row: any): boolean {
  return Boolean(row && !row.updatedBy && !row.learningUnitId && isBuiltInPracticeSlug(row.slug))
}

/**
 * The row with the status students actually experience. An untouched shipped problem is live even if an old migration
 * archived its database copy, except for the duplicates that the practice archive flag hides.
 */
export function withLiveStatus<T>(row: T): T {
  if (!isUntouchedBuiltIn(row)) return row
  const isLive = !isPracticeArchiveEnabled() || shippedBySlug.get((row as any).slug)?.isActive !== false
  return isLive ? { ...row, status: 'PUBLISHED', isActive: true, approvalStatus: 'APPROVED' } : row
}

export interface BuiltInVersion {
  row: any
  testCases: any[]
}

/** The shipped version of an untouched problem in the shape of the database rows, or null for any other question. */
export function getBuiltInVersion(row: any): BuiltInVersion | null {
  if (!isUntouchedBuiltIn(row)) return null
  const shipped = shippedBySlug.get(row.slug)
  const suite = getServerTests(`practice:${row.slug}`)
  if (!shipped || !suite) return null
  const examples = (shipped.examples || []).map((ex: any, i: number) => ({
    label: `Example ${i + 1}`,
    input: ex.input || '',
    output: ex.output || '',
    explanation: ex.explanation || '',
  }))
  return {
    row: {
      ...withLiveStatus(row),
      title: shipped.title,
      order: shipped.order,
      difficulty: shipped.difficulty,
      subdivision: shipped.subdivision,
      description: shipped.description,
      inputFormat: shipped.inputFormat,
      outputFormat: shipped.outputFormat,
      explanation: shipped.constraints || '',
      examples,
      starterCodes: { ...shipped.starterCodes },
    },
    testCases: suite.testCases.map((tc) => ({
      id: `ptc-${row.id}-${tc.testIndex}`,
      problemId: row.id,
      input: tc.input,
      expectedOutput: tc.expectedOutput,
      isHidden: tc.isHidden,
      displayOrder: tc.testIndex,
      points: 10,
      explanation: null,
    })),
  }
}

async function replaceRows(table: string, problemId: string, rows: any[]): Promise<void> {
  const { error: deleteError } = await supabaseServer.from(table).delete().eq('problemId', problemId)
  if (deleteError) throw deleteError
  if (rows.length === 0) return
  const { error } = await supabaseServer.from(table).insert(rows)
  if (error) throw error
}

/**
 * Call before the first change to a question. Brings an untouched shipped problem's database copy up to date and
 * saves it as a revision, so that the change starts from what students see and the original can be restored.
 * `updatedBy` is left alone: students keep the shipped version until the change itself is saved.
 */
export async function prepareForEdit(row: any): Promise<any> {
  const builtIn = getBuiltInVersion(row)
  if (!builtIn) return row
  const now = new Date().toISOString()
  const { row: next, testCases } = builtIn
  const stamp = { createdAt: now, updatedAt: now }

  await replaceRows('ProblemTestCase', row.id, testCases.map((tc) => ({ ...tc, ...stamp })))
  await replaceRows(
    'TestCase',
    row.id,
    testCases.map(({ displayOrder, points: _points, id: _id, ...tc }) => ({
      ...tc,
      id: `tc-${row.id}-${displayOrder}`,
      testIndex: displayOrder,
    }))
  )
  await replaceRows(
    'ProblemExample',
    row.id,
    next.examples.map((ex: any, i: number) => ({
      id: `pe-${row.id}-${i + 1}`,
      problemId: row.id,
      input: ex.input,
      expectedOutput: ex.output,
      explanation: ex.explanation || null,
      displayOrder: i + 1,
      ...stamp,
    }))
  )
  await replaceRows(
    'ProblemStarterCode',
    row.id,
    Object.entries(next.starterCodes).map(([language, code]) => ({
      id: `psc-${row.id}-${language}`,
      problemId: row.id,
      language,
      code,
      ...stamp,
    }))
  )

  const { title, order, difficulty, subdivision, description, inputFormat, outputFormat, explanation, examples } = next
  const { error } = await supabaseServer
    .from('Problem')
    .update({
      title,
      order,
      difficulty,
      subdivision,
      description,
      inputFormat,
      outputFormat,
      explanation,
      examples,
      starterCodes: next.starterCodes,
      status: next.status,
      isActive: next.isActive,
      approvalStatus: next.approvalStatus,
    })
    .eq('id', row.id)
  if (error) throw error

  const { data: revisions, error: revisionError } = await supabaseServer
    .from('ProblemRevision')
    .select('version')
    .eq('problemId', row.id)
  if (revisionError) throw revisionError
  if (!revisions || revisions.length === 0) {
    const { error: insertError } = await supabaseServer.from('ProblemRevision').insert({
      id: `rev-${row.id}-1`,
      problemId: row.id,
      version: 1,
      snapshot: { problem: next, examples, testCases, starterCodes: next.starterCodes },
      changedBy: null,
      changeSummary: 'Original version',
      createdAt: now,
    })
    if (insertError) throw insertError
  }
  return next
}

/**
 * Call before an edit that needs approval. Students keep the approved version while the edit waits, so make sure
 * that version is stored as a revision (publishing and approving do not write one).
 */
export async function keepLiveVersion(row: any): Promise<void> {
  if (row.learningUnitId || !isPublished(row) || hasUnapprovedEdit(row)) return
  const { data: revisions, error } = await supabaseServer
    .from('ProblemRevision')
    .select('version, snapshot')
    .eq('problemId', row.id)
    .order('version', { ascending: false })
  if (error) throw error
  const latest = revisions?.[0]
  if (latest?.snapshot?.problem?.updatedAt === row.updatedAt && latest.snapshot.testCases?.length > 0) return

  const version = (latest?.version || 0) + 1
  const { error: insertError } = await supabaseServer.from('ProblemRevision').insert({
    id: `rev-${row.id}-${version}`,
    problemId: row.id,
    version,
    snapshot: {
      problem: row,
      examples: row.examples || [],
      testCases: await loadTestCaseRows(row.id),
      starterCodes: row.starterCodes || {},
    },
    changedBy: row.updatedBy || null,
    changeSummary: 'Published version before review',
    createdAt: new Date().toISOString(),
  })
  if (insertError) throw insertError
}

export async function loadTestCaseRows(problemId: string): Promise<any[]> {
  for (const table of ['ProblemTestCase', 'TestCase']) {
    const { data, error } = await supabaseServer.from(table).select('*').eq('problemId', problemId)
    if (error) throw error
    if (data && data.length > 0) return data
  }
  return []
}

/** Shipped problems cannot be deleted: the app would show them again and students' submissions would be lost. */
export const BUILT_IN_DELETE_ERROR = {
  success: false,
  error: 'Built-in Question',
  message:
    'This question is built into the app and cannot be deleted. Archive it to hide it from students and keep their submissions.',
}

/** Slugs of questions that ship with the app. A new practice question with the same one would clash with them. */
export function isShippedSlug(slug: string): boolean {
  const source = getServerTests(slug)?.source
  return Boolean(source && source !== 'custom')
}

/** Position for a new question: after everything already in the belt. */
export async function nextOrderInBelt(beltId: string, beltOrder: number): Promise<number> {
  const { data, error } = await supabaseServer.from('Problem').select('order').eq('beltId', beltId)
  if (error) throw error
  const shipped = (problemsData as any[]).find((b) => b.order === beltOrder)?.problems.length || 0
  return Math.max(shipped, ...(data || []).map((p: any) => Number(p.order) || 0)) + 1
}
