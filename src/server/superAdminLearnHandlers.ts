import type { ServerResponse } from 'http'
import { supabaseServer } from './feedbackAuth'
import { readAllRows } from './readAllRows'
import { saveQuestion, toTestCaseRows } from './questionContent'
import { resolvePublicationStatus } from './questionSorting'
import { invalidateCurriculumCache } from './curriculumHandler'
import { invalidateJudgeSuiteCache } from './judge/testRepository'
import { isStoredLearnQuestion } from './studentLearn'
import { getLearnQuestionsByTopic } from '../data/learn/coding/questionBank'
import type { LearnQuestion } from '../data/learn/coding/types'
import { getLearnServerSuite } from '../../server/learn/coding/hidden/index'
import { findLearnTopic, getLearnTopicOf, LEARN_TOPICS } from '../lib/learnQuestions'

/** Content Studio for Learn > Coding: the topics with their real question counts, and the import of the built-in questions. */

interface Deps {
  SUPER_ADMIN_EMAIL: string
  sendJson: (res: ServerResponse, statusCode: number, payload: any) => any
  recordAdminAudit: (...args: any[]) => Promise<void>
}

const SAVES_AT_ONCE = 4

/** Built-in questions the database does not hold yet. Students still see these, but Content Studio cannot edit them. */
const findMissing = (topicSlug: string, storedSlugs: Set<string>): LearnQuestion[] =>
  getLearnQuestionsByTopic(topicSlug).filter((q) => !storedSlugs.has(q.slug))

export async function handleListLearnTopics({ sendJson }: Deps, res: ServerResponse) {
  const rows = (
    await readAllRows('Problem', 'id, slug, beltId, learningUnitId, subdivision, status, isActive, approvalStatus', (q) =>
      q.is('beltId', null).is('learningUnitId', null)
    )
  ).filter(isStoredLearnQuestion)
  const storedSlugs = new Set<string>(rows.map((r) => r.slug))

  const topics = LEARN_TOPICS.map((topic) => {
    const statuses = rows
      .filter((r) => getLearnTopicOf(r)?.slug === topic.slug)
      .map((r) => resolvePublicationStatus(r.status, r.isActive, r.approvalStatus))
    const count = (status: string) => statuses.filter((s) => s === status).length
    return {
      ...topic,
      total: statuses.length,
      published: count('PUBLISHED'),
      draft: count('DRAFT'),
      pendingReview: count('PENDING_REVIEW'),
      archived: count('ARCHIVED'),
      notImported: findMissing(topic.slug, storedSlugs).length,
    }
  })
  return sendJson(res, 200, { success: true, message: 'Learn topics retrieved.', data: { topics } })
}

/** The place after the last question of a topic. */
export async function getNextLearnOrder(topicTitle: string, topicSlug: string): Promise<number> {
  const rows = await readAllRows('Problem', 'id, order', (q) =>
    q.is('beltId', null).is('learningUnitId', null).eq('subdivision', topicTitle)
  )
  return Math.max(0, ...rows.map((r) => r.order || 0), ...getLearnQuestionsByTopic(topicSlug).map((q) => q.order)) + 1
}

async function importQuestion(question: LearnQuestion, adminId: string) {
  const suite = getLearnServerSuite(question.topicSlug, question.slug)
  if (!suite) throw new Error(`"${question.title}" has no built-in tests.`)

  // The built-in files hold starter code for every language; only the languages students can use are stored.
  const starterCodes = Object.fromEntries(
    question.languages!.map((language) => [language === 'nodejs' ? 'javascript' : language, question.starterCodes?.[language] ?? ''])
  )
  const now = new Date().toISOString()
  await saveQuestion({
    existing: { id: question.id },
    updates: {
      slug: question.slug,
      title: question.title,
      difficulty: question.difficulty || 'Easy',
      subdivision: question.topicTitle,
      beltId: null,
      learningUnitId: null,
      order: question.order,
      description: question.problemStatement,
      inputFormat: question.inputFormat,
      outputFormat: question.outputFormat,
      explanation: question.constraints,
      status: 'PUBLISHED',
      isActive: true,
      approvalStatus: 'APPROVED',
      publishedAt: now,
      publishedBy: adminId,
      createdBy: adminId,
      updatedBy: adminId,
      updatedAt: now,
    },
    content: {
      examples: question.examples.map((ex, i) => ({ label: `Example ${i + 1}`, ...ex })),
      testCases: toTestCaseRows(question.id, suite.testCases),
      starterCodes,
    },
    actorId: adminId,
    changeSummary: 'Imported from the built-in Learn questions',
  })
}

/**
 * Copies the built-in questions of one topic into the database, so they can be managed in Content Studio. Questions that
 * are already stored are left alone, so it is safe to run again, also after it stopped half way.
 */
export async function handleImportLearnTopic(
  { SUPER_ADMIN_EMAIL, sendJson, recordAdminAudit }: Deps,
  body: Record<string, unknown>,
  adminId: string,
  clientIp: string,
  res: ServerResponse
) {
  const topic = findLearnTopic(typeof body.topic === 'string' ? body.topic : '')
  if (!topic) {
    return sendJson(res, 404, { success: false, error: 'Topic Not Found', message: 'Choose one of the Learn Coding topics.' })
  }

  const builtIn = getLearnQuestionsByTopic(topic.slug)
  const { data: stored, error } = await supabaseServer
    .from('Problem')
    .select('id, slug')
    .in('slug', builtIn.map((q) => q.slug))
  if (error) throw error

  const waiting = findMissing(topic.slug, new Set((stored || []).map((r: any) => r.slug)))
  const imported: string[] = []
  const failed: Array<{ slug: string; error: string }> = []
  await Promise.all(
    Array.from({ length: SAVES_AT_ONCE }, async () => {
      for (let next = waiting.shift(); next; next = waiting.shift()) {
        try {
          await importQuestion(next, adminId)
          imported.push(next.slug)
        } catch (err: any) {
          failed.push({ slug: next.slug, error: err?.message || 'The question was not saved.' })
        }
      }
    })
  )

  const alreadyStored = builtIn.length - imported.length - failed.length
  const message = failed.length
    ? `${topic.title}: ${imported.length} imported, ${failed.length} not saved. ${failed[0].error}`
    : `${topic.title}: ${imported.length} imported, ${alreadyStored} already there.`
  if (imported.length > 0 || failed.length > 0) {
    await recordAdminAudit(
      SUPER_ADMIN_EMAIL,
      adminId,
      'IMPORT_LEARN_TOPIC',
      'QUESTION',
      topic.slug,
      topic.title,
      { imported, failed: failed.map((f) => f.slug), alreadyStored },
      failed.length ? 'FAILED' : 'SUCCESS',
      failed[0]?.error ?? null,
      clientIp
    )
    invalidateCurriculumCache()
    for (const slug of imported) invalidateJudgeSuiteCache(slug)
  }
  return sendJson(res, failed.length ? 500 : 200, {
    success: failed.length === 0,
    ...(failed.length && { error: message }),
    message,
    data: { topic: topic.slug, imported: imported.length, alreadyStored, failed },
  })
}
