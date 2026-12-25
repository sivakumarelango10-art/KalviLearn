import { codingTestCases } from '../data/codingTestCases'
import * as practiceModule from '../data/serverTestCases'
import { resolveLearnServerSuite } from '../../../server/learn/coding/hidden/index'
import { supabaseServer, hasPrivilegedServerKey } from '../feedbackAuth'
import { isPracticeArchiveEnabled } from '../../lib/featureFlags'

/**
 * Authoritative, server-only judge test repository for BOTH question banks:
 *   practice: the original 10-belt bank (src/server/data/serverTestCases.*)
 *   coding/learn: the topic-wise coding bank (server/learn/coding/hidden/*)
 *
 * Lookup is EXACT and source-aware. There is deliberately no fuzzy/prefix/suffix matching: an unknown or
 * ambiguous identifier resolves to nothing rather than silently grading against another question's tests.
 *
 * Accepted identifiers:
 *   "learn:<topic>:<slug>" | "learn:<slug>" explicit Learn composite ids
 *   "coding:<slug>" | "practice:<slug>"     explicit composite ids
 *   "coding-<slug>"                         CodingQuestion.id as shipped to the client
 *   "<slug>"                                bare slug (must exist in exactly one bank)
 */
export type QuestionSource = 'practice' | 'coding' | 'learn' | 'custom'

export interface JudgeCase {
  testIndex: number
  input: string
  expectedOutput: string
  isHidden: boolean
}

export interface QuestionSuite {
  source: QuestionSource
  key: string
  questionId: string
  title: string
  testCases: JudgeCase[]
  visibleCount: number
  hiddenCount: number
  /** Tests come from the database, where admins choose how many there are (the built-in practice bank always has 3 + 7). */
  fromDatabase?: boolean
}

interface RawSuite {
  title?: string
  testCases: Array<{ testIndex?: number; input: string; expectedOutput: string; isHidden?: boolean }>
}

const practiceBank = ((practiceModule as unknown as { serverTestCases?: Record<string, RawSuite> }).serverTestCases ||
  (practiceModule as unknown as { default?: Record<string, RawSuite> }).default ||
  practiceModule) as unknown as Record<string, RawSuite>
const codingBank = codingTestCases as unknown as Record<string, RawSuite>
const customBank: Record<string, RawSuite> = {}

export function registerCustomSuite(slug: string, suite: RawSuite): void {
  customBank[slug] = suite
}

export function unregisterCustomSuite(slug: string): void {
  delete customBank[slug]
}

export function getCustomSuite(slug: string): RawSuite | undefined {
  return customBank[slug]
}

const BANKS: Record<QuestionSource, Record<string, RawSuite>> = {
  practice: practiceBank,
  coding: codingBank,
  learn: {},
  custom: customBank,
}

function toSuite(source: QuestionSource, key: string, raw: RawSuite): QuestionSuite {
  const testCases = raw.testCases
    .map((tc, i) => ({
      testIndex: tc.testIndex ?? i + 1,
      input: tc.input,
      expectedOutput: tc.expectedOutput,
      // Missing flag: by convention cases 1-3 are visible, the rest hidden.
      isHidden: tc.isHidden ?? i >= 3,
    }))
    .sort((a, b) => a.testIndex - b.testIndex)
  const hiddenCount = testCases.filter((t) => t.isHidden).length
  return {
    source,
    key,
    questionId: `${source}:${key}`,
    title: raw.title || key,
    testCases,
    visibleCount: testCases.length - hiddenCount,
    hiddenCount,
  }
}

function has(source: QuestionSource, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(BANKS[source], key)
}

export type ResolveFailure = 'not_found' | 'ambiguous' | 'db_unavailable'

// Bounded in-memory judge suite cache for database-resolved test cases
interface JudgeCacheEntry {
  suite: QuestionSuite
  timestamp: number
}
const judgeSuiteCache = new Map<string, JudgeCacheEntry>()
const JUDGE_CACHE_TTL_MS = 60 * 1000 // 60 seconds TTL

/**
 * Authoritatively invalidates judge suite cache.
 * Called whenever test cases or questions are modified in admin portals.
 */
export function invalidateJudgeSuiteCache(slugOrId?: string): void {
  if (slugOrId) {
    const raw = slugOrId.trim()
    judgeSuiteCache.delete(raw)
    const normalized = raw.startsWith('practice:')
      ? raw.slice('practice:'.length)
      : raw.startsWith('coding:')
        ? raw.slice('coding:'.length)
        : raw
    judgeSuiteCache.delete(normalized)
  } else {
    judgeSuiteCache.clear()
  }
}

export function getJudgeSuiteCacheSize(): number {
  return judgeSuiteCache.size
}

export function resolveQuestion(identifier: string): { suite: QuestionSuite } | { error: ResolveFailure } {
  const id = (identifier || '').trim()

  // 0. Explicit or bare custom questions bank
  if (customBank[id]) {
    return { suite: toSuite('custom', id, customBank[id]) }
  }
  if (id.startsWith('custom:')) {
    const customKey = id.slice('custom:'.length)
    if (customBank[customKey]) {
      return { suite: toSuite('custom', customKey, customBank[customKey]) }
    }
  }

  // 1. Explicit learn: namespace
  if (id.startsWith('learn:')) {
    const learnSuite = resolveLearnServerSuite(id)
    if (learnSuite) {
      return {
        suite: {
          source: 'learn',
          key: learnSuite.slug,
          questionId: learnSuite.id,
          title: learnSuite.title,
          testCases: learnSuite.testCases,
          visibleCount: learnSuite.testCases.filter((t) => !t.isHidden).length,
          hiddenCount: learnSuite.testCases.filter((t) => t.isHidden).length,
        },
      }
    }
    return { error: 'not_found' }
  }

  const explicit = /^(practice|coding):(.+)$/.exec(id)
  if (explicit) {
    const source = explicit[1] as QuestionSource
    const key = explicit[2]
    return has(source, key) ? { suite: toSuite(source, key, BANKS[source][key]) } : { error: 'not_found' }
  }
  // CodingQuestion.id is "coding-<slug>"; only treat it as such when that coding slug really exists.
  if (id.startsWith('coding-') && (has('coding', id.slice('coding-'.length)) || resolveLearnServerSuite(id)) && !has('practice', id)) {
    const key = id.slice('coding-'.length)
    if (has('coding', key)) {
      return { suite: toSuite('coding', key, codingBank[key]) }
    }
    const learnSuite = resolveLearnServerSuite(id)
    if (learnSuite) {
      return {
        suite: {
          source: 'learn',
          key: learnSuite.slug,
          questionId: learnSuite.id,
          title: learnSuite.title,
          testCases: learnSuite.testCases,
          visibleCount: learnSuite.testCases.filter((t) => !t.isHidden).length,
          hiddenCount: learnSuite.testCases.filter((t) => t.isHidden).length,
        },
      }
    }
  }
  const inPractice = has('practice', id)
  const inCoding = has('coding', id) || Boolean(resolveLearnServerSuite(id))
  if (inPractice && inCoding) return { error: 'ambiguous' }
  if (inPractice) return { suite: toSuite('practice', id, practiceBank[id]) }
  if (inCoding) {
    if (has('coding', id)) {
      return { suite: toSuite('coding', id, codingBank[id]) }
    }
    const learnSuite = resolveLearnServerSuite(id)
    if (learnSuite) {
      return {
        suite: {
          source: 'learn',
          key: learnSuite.slug,
          questionId: learnSuite.id,
          title: learnSuite.title,
          testCases: learnSuite.testCases,
          visibleCount: learnSuite.testCases.filter((t) => !t.isHidden).length,
          hiddenCount: learnSuite.testCases.filter((t) => t.isHidden).length,
        },
      }
    }
  }
  return { error: 'not_found' }
}

/** Same resolution path the Run/Submit endpoints use; null when not found or ambiguous. */
export function getServerTests(identifier: string): QuestionSuite | null {
  const r = resolveQuestion(identifier)
  return 'suite' in r ? r.suite : null
}

/**
 * Whether students can open this database question, and may therefore run code against it.
 * Archived duplicates (status ARCHIVED with a canonical question) stay on the Practice pages until the practice archive
 * is switched on. Questions an admin took offline (DRAFT, PENDING_REVIEW, ARCHIVED without a canonical one) are not runnable.
 */
function isOpenToStudents(problem: { slug: string; isActive?: boolean; status?: string | null; canonicalProblemId?: string | null }): boolean {
  if (problem.isActive !== false && (!problem.status || problem.status === 'PUBLISHED')) return true
  const isArchivedDuplicate =
    Boolean(problem.canonicalProblemId) && (!problem.status || problem.status === 'ARCHIVED' || problem.status === 'PUBLISHED')
  return isArchivedDuplicate && !isPracticeArchiveEnabled() && has('practice', problem.slug)
}

/**
 * Asynchronous authoritative resolution path for the code judge.
 *
 * Inversion Hierarchy:
 * 0. Learn and coding ids exist only in the built-in banks, so they never depend on the database.
 * 1. Checks bounded in-memory LRU cache (TTL 60s) for rapid execution.
 * 2. Queries authoritative database records in Supabase (Problem + ProblemTestCase).
 * 3. Enforces Critical Fallback Rule:
 *    If a question has authoritative database records, use them. If the database query
 *    encounters an infrastructure error, return `{ error: 'db_unavailable' }` instead of
 *    silently falling back to outdated static files.
 * 4. Only if the question is confirmed absent from the database, or is stored there without any tests,
 *    does it resolve against the built-in tests.
 */
export async function resolveQuestionAsync(
  identifier: string
): Promise<{ suite: QuestionSuite } | { error: ResolveFailure }> {
  const id = (identifier || '').trim()
  if (/^(learn:|coding:|coding-)/.test(id)) {
    const builtIn = resolveQuestion(id)
    if ('suite' in builtIn && (builtIn.suite.source === 'learn' || builtIn.suite.source === 'coding')) return builtIn
  }

  const targetSlug = id.startsWith('custom:')
    ? id.slice('custom:'.length)
    : id.startsWith('practice:')
      ? id.slice('practice:'.length)
      : id

  // 1. Check LRU / memory cache
  const cached = judgeSuiteCache.get(targetSlug) || judgeSuiteCache.get(id)
  if (cached && Date.now() - cached.timestamp < JUDGE_CACHE_TTL_MS) {
    return { suite: cached.suite }
  }

  // If privileged database access is not configured in this environment (e.g. offline dev without service key),
  // fallback to static memory resolution
  if (!hasPrivilegedServerKey() && !(supabaseServer as any)?.__isMocked) {
    return resolveQuestion(identifier)
  }

  // 2. Query persistent database
  try {
    let problem: any = null
    const { data: bySlug, error: slugErr } = await supabaseServer
      .from('Problem')
      .select('id, slug, title, isActive, status, approvalStatus, canonicalProblemId, timeLimitMs, memoryLimitMb')
      .eq('slug', targetSlug)
      .maybeSingle()

    if (slugErr) {
      console.warn(`[testRepository] Error querying Problem by slug "${targetSlug}":`, slugErr.message)
      // Return controlled infrastructure error rather than silently falling back to outdated static data
      return { error: 'db_unavailable' }
    }

    if (bySlug) {
      problem = bySlug
    } else {
      const { data: byId, error: idErr } = await supabaseServer
        .from('Problem')
        .select('id, slug, title, isActive, status, approvalStatus, canonicalProblemId, timeLimitMs, memoryLimitMb')
        .eq('id', targetSlug)
        .maybeSingle()

      if (idErr) {
        console.warn(`[testRepository] Error querying Problem by id "${targetSlug}":`, idErr.message)
        return { error: 'db_unavailable' }
      }
      problem = byId
    }

    if (problem) {
      if (!isOpenToStudents(problem)) {
        return { error: 'not_found' }
      }

      // Query authoritative test cases from ProblemTestCase
      const { data: ptcCases, error: ptcErr } = await supabaseServer
        .from('ProblemTestCase')
        .select('displayOrder, input, expectedOutput, isHidden')
        .eq('problemId', problem.id)
        .order('displayOrder', { ascending: true })

      if (ptcErr) {
        console.warn(`[testRepository] Error querying ProblemTestCase for "${problem.id}":`, ptcErr.message)
        return { error: 'db_unavailable' }
      }

      let testCases: JudgeCase[] | null = null
      if (ptcCases && ptcCases.length > 0) {
        testCases = ptcCases.map((tc: any, i: number) => ({
          testIndex: tc.displayOrder ?? i + 1,
          input: tc.input,
          expectedOutput: tc.expectedOutput,
          isHidden: Boolean(tc.isHidden),
        }))
      } else {
        // Fallback to legacy TestCase table if ProblemTestCase not yet migrated
        const { data: legacyCases, error: tcErr } = await supabaseServer
          .from('TestCase')
          .select('testIndex, input, expectedOutput, isHidden')
          .eq('problemId', problem.id)
          .order('testIndex', { ascending: true })

        if (tcErr) {
          console.warn(`[testRepository] Error querying legacy TestCase for "${problem.id}":`, tcErr.message)
          return { error: 'db_unavailable' }
        }

        if (legacyCases && legacyCases.length > 0) {
          testCases = legacyCases.map((tc: any, i: number) => ({
            testIndex: tc.testIndex ?? i + 1,
            input: tc.input,
            expectedOutput: tc.expectedOutput,
            isHidden: Boolean(tc.isHidden),
          }))
        }
      }

      if (testCases && testCases.length > 0) {
        const rawSuite: RawSuite = {
          title: problem.title,
          testCases,
        }
        const suite: QuestionSuite = { ...toSuite('practice', problem.slug, rawSuite), fromDatabase: true }
        // Cache in memory for subsequent rapid evaluation
        judgeSuiteCache.set(problem.slug, { suite, timestamp: Date.now() })
        judgeSuiteCache.set(problem.id, { suite, timestamp: Date.now() })
        return { suite }
      }

      // Stored without tests: use the built-in tests of the same question, if there are any.
      return resolveQuestion(problem.slug)
    }
  } catch (err: any) {
    console.warn(`[testRepository] Exception querying database for question "${identifier}":`, err)
    return { error: 'db_unavailable' }
  }

  // 3. Fallback to static memory suite for questions not yet migrated to DB or synthetic test fixtures
  return resolveQuestion(identifier)
}

export async function getServerTestsAsync(identifier: string): Promise<QuestionSuite | null> {
  const r = await resolveQuestionAsync(identifier)
  return 'suite' in r ? r.suite : null
}

export function listAllQuestionIds(): string[] {
  return [
    ...Object.keys(practiceBank).map((k) => `practice:${k}`),
    ...Object.keys(codingBank).map((k) => `coding:${k}`),
    ...Object.keys(customBank).map((k) => `custom:${k}`),
  ]
}

/** Bare slugs present in both banks (must be empty: a bare slug would be ambiguous). */
export function findCrossBankCollisions(): string[] {
  return Object.keys(codingBank).filter((k) => has('practice', k))
}
