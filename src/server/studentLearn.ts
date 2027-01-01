import { supabaseServer } from './feedbackAuth'
import { loadQuestionContent } from './questionContent'
import { isOpenToStudents } from './practiceVisibility'
import { readAllRows } from './readAllRows'
import { isBuiltInLearnSlug } from './judge/questionId'
import {
  getLearnLanguages,
  getLearnTopicOf,
  learnQuestionId,
  toLearnStarterCodes,
  type LearnQuestionCard,
  type StoredLearnCatalog,
} from '../lib/learnQuestions'
import type { LearnQuestion } from '../data/learn/coding/types'

/**
 * What students see under Learn > Coding. The database decides, as it does for Practice: a stored question is shown with
 * its stored text and tests, and one an admin took offline is not shown. Built-in questions the database does not hold
 * are added by the pages themselves, which already contain them.
 */

const LIST_COLUMNS =
  'id, slug, title, description, difficulty, order, beltId, learningUnitId, subdivision, starterCodes, isActive, status'

/** Whether this row replaces the built-in Learn question with the same slug, even when students cannot open it. */
export const isStoredLearnQuestion = (row: any): boolean =>
  Boolean(getLearnTopicOf(row)) || String(row.id).startsWith('learn:')

function toCard(row: any): LearnQuestionCard | null {
  const topic = getLearnTopicOf(row)
  if (!topic || !isOpenToStudents(row, false)) return null
  return {
    id: learnQuestionId(topic.slug, row.slug),
    slug: row.slug,
    topicSlug: topic.slug,
    title: row.title,
    order: row.order,
    difficulty: row.difficulty,
    problemStatement: row.description || '',
    languages: getLearnLanguages(row.starterCodes),
  }
}

export async function getStudentLearnCatalog(): Promise<StoredLearnCatalog> {
  const rows = await readAllRows('Problem', LIST_COLUMNS, (q) => q.is('beltId', null).is('learningUnitId', null))
  const catalog: StoredLearnCatalog = { questions: [], closed: [] }
  for (const row of rows.filter(isStoredLearnQuestion)) {
    const card = toCard(row)
    if (card) catalog.questions.push(card)
    // Only built-in questions are named here, so unpublished work is not revealed.
    else if (isBuiltInLearnSlug(row.slug)) catalog.closed.push(row.slug)
  }
  return catalog
}

/**
 * One stored question, 'built-in' when the database does not hold this built-in question, or null when students cannot
 * open it. Throws when the database cannot be read.
 */
export async function getStudentLearnQuestion(topicSlug: string, slug: string): Promise<LearnQuestion | 'built-in' | null> {
  const { data: row, error } = await supabaseServer.from('Problem').select('*').eq('slug', slug).maybeSingle()
  if (error) throw error
  if (!row || !isStoredLearnQuestion(row)) return isBuiltInLearnSlug(slug, topicSlug) ? 'built-in' : null

  const card = toCard(row)
  const topic = getLearnTopicOf(row)
  if (!card || !topic || topic.slug !== topicSlug) return null

  const { examples, testCases, starterCodes } = await loadQuestionContent(row)
  const visible = testCases.filter((tc: any) => !tc.isHidden)
  return {
    ...card,
    topicId: topic.slug,
    topicTitle: topic.title,
    inputFormat: row.inputFormat || '',
    outputFormat: row.outputFormat || '',
    constraints: row.explanation || '',
    examples: examples.map((ex: any) => ({
      input: ex.input ?? '',
      output: ex.output ?? ex.expectedOutput ?? '',
      explanation: ex.explanation || '',
    })),
    visibleTests: visible.map((tc: any) => ({ testIndex: tc.displayOrder, input: tc.input, expectedOutput: tc.expectedOutput })),
    testCaseMeta: { visibleCount: visible.length, hiddenCount: testCases.length - visible.length, totalCount: testCases.length },
    starterCodes: toLearnStarterCodes(starterCodes) as Record<string, string>,
    inputMode: 'plain',
  }
}
