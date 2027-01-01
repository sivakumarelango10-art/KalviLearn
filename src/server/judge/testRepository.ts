import { codingTestCases } from '../data/codingTestCases'
import * as practiceModule from '../data/serverTestCases'
import { resolveLearnServerSuite } from '../../../server/learn/coding/hidden/index'
import { supabaseServer, hasPrivilegedServerKey } from '../feedbackAuth'
import { isOpenToStudents } from '../practiceVisibility'
import { isStoredLearnQuestion } from '../studentLearn'
import { getLearnLanguages, getLearnTopicOf, learnQuestionId } from '../../lib/learnQuestions'
import {
  getSupportedLanguagesForQuestion,
  isPythonOnlyQuestion,
  normalizeLanguage,
  type SupportedLanguage,
} from './questionId'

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
  /** Set for stored Learn questions, where admins choose the languages. */
  languages?: SupportedLanguage[]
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
const PROBLEM_COLUMNS =
  'id, slug, title, isActive, status, canonicalProblemId, beltId, learningUnitId, subdivision, starterCodes'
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
    // A question is also cached under its id.
    for (const [key, entry] of judgeSuiteCache) if (entry.suite.key === normalized) judgeSuiteCache.delete(key)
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
 * Asynchronous authoritative resolution path for the code judge.
 *
 * Inversion Hierarchy:
 * 0. Coding ids exist only in the built-in bank, so they never depend on the database.
 * 1. Checks bounded in-memory LRU cache (TTL 60s) for rapid execution.
 * 2. Queries authoritative database records in Supabase (Problem + ProblemTestCase).
 * 3. Enforces Critical Fallback Rule:
 *    If a question has authoritative database records, use them. If the database query
 *    encounters an infrastructure error, return `{ error: 'db_unavailable' }` instead of
 *    silently falling back to outdated static files.
 * 4. Only if the question is confirmed absent from the database, or is stored there without any tests,
 *    does it resolve against the built-in tests.
 * Learn questions follow the same rules. A learn: id never reaches a Practice question, and a stored Learn question is
 * always reported as one, so solving it earns no Practice credit.
 */
export async function resolveQuestionAsync(
  identifier: string
): Promise<{ suite: QuestionSuite } | { error: ResolveFailure }> {
  const id = (identifier || '').trim()
  let learnId = /^learn:(?:(?<topic>[^:]+):)?(?<slug>[^:]+)$/.exec(id)?.groups
  if (/^(coding:|coding-)/.test(id)) {
    const builtIn = resolveQuestion(id)
    if ('suite' in builtIn && builtIn.suite.source === 'coding') return builtIn
    if ('suite' in builtIn && builtIn.suite.source === 'learn') learnId = { slug: builtIn.suite.key }
  }
  // A learn: id names the topic too, and it has to be the right one.
  const isWanted = (suite: QuestionSuite) =>
    !learnId || (suite.source === 'learn' && (!learnId.topic || suite.questionId === learnQuestionId(learnId.topic, suite.key)))

  const targetSlug = learnId
    ? learnId.slug
    : id.startsWith('custom:')
      ? id.slice('custom:'.length)
      : id.startsWith('practice:')
        ? id.slice('practice:'.length)
        : id

  // 1. Check LRU / memory cache
  const cached = judgeSuiteCache.get(targetSlug) || judgeSuiteCache.get(id)
  if (cached && Date.now() - cached.timestamp < JUDGE_CACHE_TTL_MS && isWanted(cached.suite)) {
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
      .select(PROBLEM_COLUMNS)
      .eq('slug', targetSlug)
      .maybeSingle()

    if (slugErr) {
      console.warn(`[testRepository] Error querying Problem by slug "${targetSlug}":`, slugErr.message)
      // Return controlled infrastructure error rather than silently falling back to outdated static data
      return { error: 'db_unavailable' }
    }

    if (bySlug) {
      // A Practice question that happens to share the slug does not replace the Learn question.
      problem = learnId && !isStoredLearnQuestion(bySlug) ? null : bySlug
    } else if (!learnId) {
      const { data: byId, error: idErr } = await supabaseServer
        .from('Problem')
        .select(PROBLEM_COLUMNS)
        .eq('id', targetSlug)
        .maybeSingle()

      if (idErr) {
        console.warn(`[testRepository] Error querying Problem by id "${targetSlug}":`, idErr.message)
        return { error: 'db_unavailable' }
      }
      problem = byId
    }

    if (problem) {
      const learnTopic = getLearnTopicOf(problem)
      const isLearn = isStoredLearnQuestion(problem)
      if (!isOpenToStudents(problem, !isLearn && has('practice', problem.slug)) || (isLearn && !learnTopic)) {
        return { error: 'not_found' }
      }
      const learnDetails: Partial<QuestionSuite> = learnTopic
        ? { questionId: learnQuestionId(learnTopic.slug, problem.slug), languages: getLearnLanguages(problem.starterCodes) }
        : {}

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
        const suite: QuestionSuite = {
          ...toSuite(learnTopic ? 'learn' : 'practice', problem.slug, rawSuite),
          ...learnDetails,
          fromDatabase: true,
        }
        // Cache in memory for subsequent rapid evaluation
        judgeSuiteCache.set(problem.slug, { suite, timestamp: Date.now() })
        judgeSuiteCache.set(problem.id, { suite, timestamp: Date.now() })
        return isWanted(suite) ? { suite } : { error: 'not_found' }
      }

      // Stored without tests: use the built-in tests of the same question, if there are any.
      const builtIn = resolveQuestion(learnTopic ? `learn:${problem.slug}` : problem.slug)
      if ('error' in builtIn) return builtIn
      const suite = { ...builtIn.suite, ...learnDetails }
      return isWanted(suite) ? { suite } : { error: 'not_found' }
    }
  } catch (err: any) {
    console.warn(`[testRepository] Exception querying database for question "${identifier}":`, err)
    return { error: 'db_unavailable' }
  }

  // 3. Fallback to static memory suite for questions not yet migrated to DB or synthetic test fixtures
  return resolveQuestion(identifier)
}

/** Why this question cannot be answered in this language, or null when it can. */
export function getLanguageProblem(questionId: string, language: string, suite?: QuestionSuite | null): string | null {
  const allowed = suite?.languages ?? getSupportedLanguagesForQuestion(questionId)
  const wanted = normalizeLanguage(language)
  if (wanted && allowed.includes(wanted)) return null
  if (isPythonOnlyQuestion(questionId) && allowed.join() === 'python') return 'This question only supports Python.'
  const names: Record<string, string> = { nodejs: 'JavaScript', cpp: 'C++', java: 'Java', python: 'Python' }
  return `${names[language] || language} isn't available for this question yet.`
}

/** The same check before a question has been looked up. Only Learn questions limit their languages. */
export async function findLanguageProblem(questionId: string, language: string): Promise<string | null> {
  const resolved = questionId.startsWith('learn:') ? await resolveQuestionAsync(questionId) : null
  return getLanguageProblem(questionId, language, resolved && 'suite' in resolved ? resolved.suite : null)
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
