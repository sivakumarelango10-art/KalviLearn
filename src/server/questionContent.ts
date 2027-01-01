import { supabaseServer } from './feedbackAuth'

/**
 * Saving a question replaces its examples, starter codes and test cases. Doing that with separate delete and insert
 * requests can lose every test when a later request fails, so all of it goes through the `save_question_atomic`
 * database function, which either saves everything (including the revision snapshot) or changes nothing.
 */

export interface QuestionContent {
  examples: any[]
  testCases: any[]
  starterCodes: Record<string, string>
}

const isFilledObject = (value: unknown): value is Record<string, string> =>
  !!value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).length > 0

/** Reads the stored content. Throws on a failed read, so a read error is never mistaken for "no tests". */
export async function loadQuestionContent(problem: any): Promise<QuestionContent> {
  let examples: any[] = Array.isArray(problem.examples) ? problem.examples : []
  if (examples.length === 0) {
    const { data, error } = await supabaseServer
      .from('ProblemExample')
      .select('*')
      .eq('problemId', problem.id)
      .order('displayOrder', { ascending: true })
    if (error) throw error
    examples = (data || []).map((ex: any, idx: number) => ({
      label: `Example ${idx + 1}`,
      input: ex.input || '',
      output: ex.expectedOutput || '',
      explanation: ex.explanation || '',
    }))
  }

  let starterCodes: Record<string, string> = isFilledObject(problem.starterCodes) ? problem.starterCodes : {}
  if (!isFilledObject(starterCodes)) {
    const { data, error } = await supabaseServer.from('ProblemStarterCode').select('*').eq('problemId', problem.id)
    if (error) throw error
    starterCodes = Object.fromEntries((data || []).map((row: any) => [row.language, String(row.code ?? '')]))
  }

  const { data: cases, error: casesErr } = await supabaseServer
    .from('ProblemTestCase')
    .select('*')
    .eq('problemId', problem.id)
    .order('displayOrder', { ascending: true })
  if (casesErr) throw casesErr
  let testCases: any[] = cases || []
  if (testCases.length === 0) {
    const { data: legacy, error: legacyErr } = await supabaseServer
      .from('TestCase')
      .select('*')
      .eq('problemId', problem.id)
      .order('testIndex', { ascending: true })
    if (legacyErr) throw legacyErr
    testCases = legacy || []
  }

  return { examples, testCases: toTestCaseRows(problem.id, testCases), starterCodes }
}

export function toTestCaseRows(problemId: string, testCases: any[]): any[] {
  const now = new Date().toISOString()
  return testCases.map((tc: any, idx: number) => ({
    id: `ptc-${problemId}-${idx + 1}`,
    problemId,
    input: tc.input,
    expectedOutput: tc.expectedOutput,
    isHidden: Boolean(tc.isHidden),
    displayOrder: tc.displayOrder || tc.testIndex || idx + 1,
    points: typeof tc.points === 'number' ? tc.points : 10,
    explanation: tc.explanation || tc.description || null,
    createdAt: now,
    updatedAt: now,
  }))
}

/**
 * Saves the question, its content and a new revision in one transaction, then applies the remaining columns
 * (approval and publication details) that the database function does not cover.
 */
export async function saveQuestion(input: {
  existing: any
  updates: Record<string, any>
  content: QuestionContent
  actorId: string
  changeSummary: string
}): Promise<{ updated: any; version: number }> {
  const { existing, updates, content, actorId, changeSummary } = input
  const next = { ...existing, ...updates }

  const { data: saved, error: saveErr } = await supabaseServer.rpc('save_question_atomic', {
    p_id: existing.id,
    p_slug: next.slug,
    p_title: next.title,
    p_difficulty: next.difficulty,
    p_status: next.status || (next.isActive ? 'PUBLISHED' : 'DRAFT'),
    p_is_active: Boolean(next.isActive),
    p_order: next.order ?? 0,
    p_learning_unit_id: next.learningUnitId ?? null,
    p_belt_id: next.beltId ?? null,
    p_subdivision: next.subdivision ?? null,
    p_description: next.description ?? '',
    p_input_format: next.inputFormat ?? '',
    p_output_format: next.outputFormat ?? '',
    p_explanation: next.explanation ?? null,
    p_time_limit_ms: next.timeLimitMs || 2000,
    p_memory_limit_mb: next.memoryLimitMb || 256,
    p_examples: content.examples,
    p_starter_codes: content.starterCodes,
    p_test_cases: content.testCases,
    p_admin_id: actorId,
    p_change_summary: changeSummary,
  })
  if (saveErr || !saved?.success) {
    console.error('[question-save] save_question_atomic failed:', saveErr)
    throw new Error(
      `The question was not saved and its existing tests are unchanged. ${saveErr?.message || 'Please try again.'}`
    )
  }

  const { data: updated, error: updErr } = await supabaseServer
    .from('Problem')
    .update({ ...updates, examples: content.examples, starterCodes: content.starterCodes })
    .eq('id', existing.id)
    .select()
    .single()
  if (updErr) throw updErr

  return { updated, version: Number(saved.version) }
}

/**
 * Works out what restoring a revision should write. Some older revisions were stored without test cases or starter
 * codes; for those the current ones are kept, because restoring an empty list would delete every test.
 */
export async function contentFromSnapshot(
  problem: any,
  snapshot: any
): Promise<{ content: QuestionContent; keptCurrentTests: boolean }> {
  const current = await loadQuestionContent(problem)
  const hasTests = Array.isArray(snapshot?.testCases) && snapshot.testCases.length > 0
  const examples = Array.isArray(snapshot?.examples)
    ? snapshot.examples.map((ex: any, idx: number) => ({
        label: ex.label || `Example ${idx + 1}`,
        input: ex.input || '',
        output: ex.output || ex.expectedOutput || '',
        explanation: ex.explanation || '',
      }))
    : current.examples
  return {
    content: {
      examples,
      testCases: hasTests ? toTestCaseRows(problem.id, snapshot.testCases) : current.testCases,
      starterCodes: isFilledObject(snapshot?.starterCodes) ? snapshot.starterCodes : current.starterCodes,
    },
    keptCurrentTests: !hasTests && current.testCases.length > 0,
  }
}

export function toExampleRows(problemId: string, examples: any[]): any[] {
  const now = new Date().toISOString()
  return examples.map((ex: any, idx: number) => ({
    id: `pe-${problemId}-${idx + 1}`,
    problemId,
    input: ex.input || '',
    expectedOutput: ex.expectedOutput || ex.output || '',
    explanation: ex.explanation || null,
    displayOrder: idx + 1,
    createdAt: now,
    updatedAt: now,
  }))
}
