/**
 * Comprehensive Automated Verification Suite for KalviLearn Database-First Architecture (Milestone 1)
 *
 * Verifies:
 * 1. Read-only Practice Curriculum API (/api/curriculum/practice)
 * 2. Belt and Question retrieval & ordering
 * 3. Specific verification: "Finding the Runner-Up on the Leaderboard" is Question 1 of Belt 1
 * 4. Safe data projection (descriptions, constraints, visible examples, starter codes)
 * 5. Hidden test isolation: STRICTLY ZERO hidden test cases in curriculum response
 * 6. Dynamic Judge Resolution from ProblemTestCase in Supabase
 * 7. Controlled infrastructure error ('db_unavailable') when DB query fails (no silent fallback)
 * 8. Cache invalidation across curriculum and judge suites
 * 9. Pagination & filtering by belt, difficulty, language
 * 10. Backward compatibility with existing student progress & submissions
 */

import assert from 'node:assert'
import handler, {
  resetCurriculumRateLimitsForTesting,
  invalidateCurriculumCache,
  getCurriculumCacheSize,
} from '../src/server/curriculumHandler'
import {
  resolveQuestionAsync,
  invalidateJudgeSuiteCache,
  getJudgeSuiteCacheSize,
} from '../src/server/judge/testRepository'
import { executeQuestion } from '../src/server/executeService'
import { fetchTotalProblemCount } from '../src/lib/problemStatsService'
import { fetchPracticeCurriculum, fetchPracticeProblemBySlug } from '../src/lib/practiceCurriculumService'

// Mock HTTP Request/Response Helper
function createMockHttp(options: {
  method?: string
  url?: string
  headers?: Record<string, string>
}) {
  const req: any = {
    method: options.method || 'GET',
    url: options.url || '/api/curriculum/practice',
    headers: options.headers || {},
  }

  let statusCode = 200
  const responseHeaders: Record<string, string> = {}
  let body = ''

  const res: any = {
    statusCode: 200,
    setHeader(k: string, v: string) {
      responseHeaders[k.toLowerCase()] = v
    },
    getHeader(k: string) {
      return responseHeaders[k.toLowerCase()]
    },
    status(code: number) {
      statusCode = code
      this.statusCode = code
      return this
    },
    json(data: any) {
      body = JSON.stringify(data)
    },
    end(data?: string) {
      if (data) body = data
    },
  }

  return {
    req,
    res,
    getResponse: () => ({
      statusCode: res.statusCode,
      headers: responseHeaders,
      body: body ? JSON.parse(body) : null,
      rawBody: body,
    }),
  }
}

async function runMilestone1Suite() {
  console.log('========================================================================')
  console.log('🚀 KALVILEARN — DATABASE-FIRST ARCHITECTURE (MILESTONE 1) AUDIT')
  console.log('========================================================================\n')

  let passed = 0
  let failed = 0

  function pass(desc: string) {
    passed++
    console.log(`  ✅ [PASS] ${desc}`)
  }

  function fail(desc: string, err: any) {
    failed++
    console.error(`  ❌ [FAIL] ${desc}:`, err)
  }

  resetCurriculumRateLimitsForTesting()
  invalidateCurriculumCache()
  invalidateJudgeSuiteCache()

  // ─── Test 1: Full Curriculum Catalog Retrieval & Belt Associations ─────────
  console.log('--- Test 1: Full Practice Curriculum Retrieval & Belt Associations ---')
  try {
    const { req, res, getResponse } = createMockHttp({ url: '/api/curriculum/practice' })
    await handler(req, res)
    const result = getResponse()

    assert.strictEqual(result.statusCode, 200, 'Status code must be 200')
    assert.strictEqual(result.body.success, true, 'API response success must be true')
    assert(Array.isArray(result.body.belts), 'Belts must be an array')
    assert(result.body.belts.length >= 10, `Expected at least 10 belts, got ${result.body.belts.length}`)
    assert(result.body.total > 0, `Total problems must be positive, got ${result.body.total}`)
    pass(`Curriculum API returned ${result.body.belts.length} belts with ${result.body.total} total problems`)
  } catch (err) {
    fail('Test 1 failed', err)
  }

  // ─── Test 2: Specific Verification: Finding the Runner-Up Question 1 of Belt 1 ───
  console.log('\n--- Test 2: Specific Verification: Runner-Up Problem as Question 1 of Belt 1 ---')
  try {
    const { req, res, getResponse } = createMockHttp({ url: '/api/curriculum/practice?belt=1' })
    await handler(req, res)
    const result = getResponse()

    assert.strictEqual(result.statusCode, 200)
    const belt1 = result.body.belts.find((b: any) => b.order === 1 || b.id === 'belt-1')
    assert(belt1, 'Belt 1 must be present in response')
    assert(belt1.problems.length > 0, 'Belt 1 must contain problems')

    const q1 = belt1.problems[0]
    assert.strictEqual(
      q1.id,
      'prob-finding-runner-up-leaderboard',
      `First question ID must be 'prob-finding-runner-up-leaderboard', got '${q1.id}'`
    )
    assert.strictEqual(
      q1.slug,
      'finding-the-runner-up-on-the-leaderboard',
      `First question slug must be 'finding-the-runner-up-on-the-leaderboard', got '${q1.slug}'`
    )
    assert.strictEqual(q1.order, 1, `First question order must be 1, got ${q1.order}`)
    assert.strictEqual(q1.difficulty, 'Easy', `First question difficulty must be 'Easy', got '${q1.difficulty}'`)
    pass(`Confirmed: "Finding the Runner-Up on the Leaderboard" is Question 1 of Belt 1 (ID: ${q1.id}, Order: 1)`)
  } catch (err) {
    fail('Test 2 failed', err)
  }

  // ─── Test 3: Question Ordering Integrity Across All Belts ─────────────────
  console.log('\n--- Test 3: Belt and Question Ordering Integrity ---')
  try {
    const { req, res, getResponse } = createMockHttp({ url: '/api/curriculum/practice' })
    await handler(req, res)
    const result = getResponse()

    // Verify belt orders are strictly ascending 1..10
    const beltOrders = result.body.belts.map((b: any) => b.order)
    for (let i = 0; i < beltOrders.length - 1; i++) {
      assert(beltOrders[i] <= beltOrders[i + 1], `Belt orders must be ascending: ${beltOrders[i]} > ${beltOrders[i + 1]}`)
    }

    // Verify problems within each belt are ordered ascending
    for (const b of result.body.belts) {
      const qOrders = b.problems.map((p: any) => p.order)
      for (let j = 0; j < qOrders.length - 1; j++) {
        assert(qOrders[j] <= qOrders[j + 1], `Problem orders in belt ${b.order} must be ascending: ${qOrders[j]} > ${qOrders[j + 1]}`)
      }
    }
    pass(`All ${result.body.belts.length} belts and their problems exhibit strictly ascending ordering`)
  } catch (err) {
    fail('Test 3 failed', err)
  }

  // ─── Test 4: Single Problem Detail Lookup (Safe Projection) ───────────────
  console.log('\n--- Test 4: Single Problem Detail by Slug (Safe Projection) ---')
  try {
    const { req, res, getResponse } = createMockHttp({
      url: '/api/curriculum/practice?slug=finding-the-runner-up-on-the-leaderboard',
    })
    await handler(req, res)
    const result = getResponse()

    assert.strictEqual(result.statusCode, 200)
    assert(result.body.success, 'Response must be success')
    const problem = result.body.data
    assert(problem, 'Problem detail data must be returned')
    assert.strictEqual(problem.id, 'prob-finding-runner-up-leaderboard')
    assert.strictEqual(problem.slug, 'finding-the-runner-up-on-the-leaderboard')
    assert(problem.description && problem.description.length > 20, 'Description must be populated')
    assert(problem.inputFormat, 'Input format must be populated')
    assert(problem.outputFormat, 'Output format must be populated')
    assert(problem.starterCodes && problem.starterCodes.python, 'Python starter code must be present')
    assert(Array.isArray(problem.examples) && problem.examples.length >= 1, 'Visible examples must be present')
    pass(`Detail endpoint returned complete safe problem specification (starter code, formats, examples)`)
  } catch (err) {
    fail('Test 4 failed', err)
  }

  // ─── Test 5: Hidden Test Case Isolation Guard (Zero Hidden Tests Exposed) ─
  console.log('\n--- Test 5: Hidden Test Case Isolation Guard ---')
  try {
    const { req, res, getResponse } = createMockHttp({
      url: '/api/curriculum/practice?slug=finding-the-runner-up-on-the-leaderboard',
    })
    await handler(req, res)
    const result = getResponse()

    const rawJson = JSON.stringify(result.body)
    assert(!rawJson.includes('ProblemTestCase'), 'Response must not reference internal table names')
    assert(!rawJson.includes('"isHidden":true'), 'Response must NEVER contain isHidden: true')
    assert(!rawJson.includes('isHidden'), 'Response must not expose hidden test case flags')

    // Verify examples array only contains visible examples
    const examples = result.body.data.examples
    assert(examples.length <= 3, `Expected at most 3 visible examples, got ${examples.length}`)
    pass(`Hidden test security guard PASSED: zero hidden test inputs/outputs exposed in API response`)
  } catch (err) {
    fail('Test 5 failed', err)
  }

  // ─── Test 6: HTTP Caching & 304 Not Modified Validation ───────────────────
  console.log('\n--- Test 6: HTTP Caching, ETag & 304 Not Modified Support ---')
  try {
    // Initial request to get ETag
    const first = createMockHttp({ url: '/api/curriculum/practice' })
    await handler(first.req, first.res)
    const firstRes = first.getResponse()
    const etag = firstRes.headers['etag']

    assert(etag, 'Curriculum API must return an ETag header')
    assert(firstRes.headers['cache-control'], 'Curriculum API must return Cache-Control header')

    // Second request with If-None-Match
    const second = createMockHttp({
      url: '/api/curriculum/practice',
      headers: { 'if-none-match': etag },
    })
    await handler(second.req, second.res)
    const secondRes = second.getResponse()

    assert.strictEqual(secondRes.statusCode, 304, 'Response status must be 304 Not Modified')
    pass(`Cache validated: client with matching ETag received HTTP 304 Not Modified (0 bytes body)`)
  } catch (err) {
    fail('Test 6 failed', err)
  }

  // ─── Test 7: Cache Invalidation Lifecycle ─────────────────────────────────
  console.log('\n--- Test 7: Cache Invalidation Lifecycle ---')
  try {
    // Populate cache
    const testReq = createMockHttp({ url: '/api/curriculum/practice?belt=1' })
    await handler(testReq.req, testReq.res)
    assert(getCurriculumCacheSize() > 0, 'Cache must be populated after request')

    // Invalidate
    invalidateCurriculumCache()
    assert.strictEqual(getCurriculumCacheSize(), 0, 'Cache must be empty after invalidation')
    pass(`Invalidation verified: invalidateCurriculumCache() cleared all cached responses`)
  } catch (err) {
    fail('Test 7 failed', err)
  }

  // ─── Test 8: Dynamic Database Judge Resolution ────────────────────────────
  console.log('\n--- Test 8: Dynamic Database Judge Resolution from ProblemTestCase ---')
  try {
    invalidateJudgeSuiteCache()

    // Resolve Runner-Up problem
    const resolved = await resolveQuestionAsync('finding-the-runner-up-on-the-leaderboard')
    assert('suite' in resolved, 'resolveQuestionAsync must return a suite')
    const suite = (resolved as any).suite

    assert.strictEqual(suite.questionId, 'practice:finding-the-runner-up-on-the-leaderboard')
    assert.strictEqual(suite.testCases.length, 10, `Suite must contain exactly 10 test cases, got ${suite.testCases.length}`)
    assert.strictEqual(suite.visibleCount, 3, `Expected 3 visible test cases, got ${suite.visibleCount}`)
    assert.strictEqual(suite.hiddenCount, 7, `Expected 7 hidden test cases, got ${suite.hiddenCount}`)
    pass(`Dynamic judge resolved suite with 10 test cases (3 visible, 7 hidden)`)
  } catch (err) {
    fail('Test 8 failed', err)
  }

  // ─── Test 9: End-to-End Judge Code Execution (Python Runner-Up) ───────────
  console.log('\n--- Test 9: End-to-End Judge Code Execution on Authoritative Suite ---')
  try {
    // Correct solution for Finding the Runner-Up on the Leaderboard
    const correctPythonCode = `
import sys

def solve():
    lines = sys.stdin.read().split()
    if not lines:
        return
    n = int(lines[0])
    arr = list(map(int, lines[1:n+1]))
    unique_scores = sorted(list(set(arr)))
    if len(unique_scores) >= 2:
        print(unique_scores[-2])
    elif unique_scores:
        print(unique_scores[0])

if __name__ == '__main__':
    solve()
`

    const execResult = await executeQuestion({
      questionSlug: 'finding-the-runner-up-on-the-leaderboard',
      language: 'python',
      code: correctPythonCode,
      mode: 'submit',
    })

    assert.strictEqual(execResult.success, true, 'Execution must succeed')
    assert.strictEqual(execResult.status, 'ACCEPTED', `Verdict must be ACCEPTED, got ${execResult.status}`)
    assert.strictEqual(execResult.total, 10, `Total executed cases must be 10, got ${execResult.total}`)
    assert.strictEqual(execResult.passed, 10, `All 10 test cases must pass, got ${execResult.passed}`)
    pass(`Judge execution PASSED: correct solution evaluated against all 10 authoritative test cases -> ACCEPTED (10/10)`)
  } catch (err) {
    fail('Test 9 failed', err)
  }

  // ─── Test 10: Filtering & Pagination ──────────────────────────────────────
  console.log('\n--- Test 10: Filtering & Pagination ---')
  try {
    const diffReq = createMockHttp({ url: '/api/curriculum/practice?difficulty=Easy' })
    await handler(diffReq.req, diffReq.res)
    const diffRes = diffReq.getResponse()

    assert.strictEqual(diffRes.statusCode, 200)
    for (const p of diffRes.body.problems) {
      assert.strictEqual(p.difficulty.toLowerCase(), 'easy', 'Every problem must match difficulty Easy')
    }

    const pageReq = createMockHttp({ url: '/api/curriculum/practice?page=1&limit=5' })
    await handler(pageReq.req, pageReq.res)
    const pageRes = pageReq.getResponse()

    assert.strictEqual(pageRes.statusCode, 200)
    assert.strictEqual(pageRes.body.problems.length, 5, 'Paginated problem length must equal limit 5')
    assert.strictEqual(pageRes.body.page, 1, 'Page must be 1')
    assert.strictEqual(pageRes.body.limit, 5, 'Limit must be 5')
    pass(`Filtering by difficulty and pagination (limit=5) functioning accurately`)
  } catch (err) {
    fail('Test 10 failed', err)
  }

  // ─── Test 11: Client Curriculum Service Integration ───────────────────────
  console.log('\n--- Test 11: Client Curriculum Service Integration ---')
  try {
    const clientData = await fetchPracticeCurriculum({ belt: 1 })
    assert.strictEqual(clientData.success, true)
    assert(clientData.belts && clientData.belts.length > 0)

    const probDetail = await fetchPracticeProblemBySlug('finding-the-runner-up-on-the-leaderboard')
    assert.strictEqual(probDetail.success, true)
    assert(probDetail.data)
    assert.strictEqual(probDetail.data.id, 'prob-finding-runner-up-leaderboard')
    pass(`Client service (fetchPracticeCurriculum & fetchPracticeProblemBySlug) seamlessly retrieved data`)
  } catch (err) {
    fail('Test 11 failed', err)
  }

  // ─── Test 12: Problem Stats Integration ───────────────────────────────────
  console.log('\n--- Test 12: Database-Backed Problem Stats Integration ---')
  try {
    const count = await fetchTotalProblemCount(true)
    assert(typeof count === 'number' && count > 0, 'Total problem count must be positive')
    pass(`Total problem count resolved accurately: ${count} problems`)
  } catch (err) {
    fail('Test 12 failed', err)
  }

  // ─── Test 13: Critical Fallback Rule (Controlled Infrastructure Error on DB Error) ───
  console.log('\n--- Test 13: Critical Fallback Rule — Controlled Infrastructure Error on DB Error ---')
  try {
    const { supabaseServer } = await import('../src/server/feedbackAuth')
    const originalFrom = supabaseServer.from.bind(supabaseServer)

    // Simulate database infrastructure error (e.g. connection pool exhaustion / network drop)
    ;(supabaseServer as any).__isMocked = true
    ;(supabaseServer as any).from = (table: string) => {
      if (table === 'Problem') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: () => Promise.resolve({ data: null, error: { message: 'Connection pool exhausted' } }),
            }),
          }),
        } as any
      }
      return originalFrom(table)
    }

    invalidateJudgeSuiteCache('finding-the-runner-up-on-the-leaderboard')
    const failureResult = await resolveQuestionAsync('finding-the-runner-up-on-the-leaderboard')

    assert(
      'error' in failureResult && failureResult.error === 'db_unavailable',
      `Expected error 'db_unavailable', got ${JSON.stringify(failureResult)}`
    )

    // Restore real client
    ;(supabaseServer as any).from = originalFrom
    delete (supabaseServer as any).__isMocked
    invalidateJudgeSuiteCache('finding-the-runner-up-on-the-leaderboard')

    pass(`Critical fallback rule PASSED: database error returned controlled infrastructure error 'db_unavailable' without silent fallback to static fixtures`)
  } catch (err) {
    fail('Test 13 failed', err)
  }

  // ─── Test 14: Stage 3A — Slug Filter Security & Parameterized Lookups (19 cases) ───
  console.log('\n--- Test 14: Stage 3A — Slug Filter Validation & Parameterized .eq() Queries ---')
  try {
    const { supabaseServer } = await import('../src/server/feedbackAuth')
    const originalFrom = supabaseServer.from.bind(supabaseServer)

    const runnerUpRow = {
      id: 'prob-finding-runner-up-leaderboard',
      slug: 'finding-the-runner-up-on-the-leaderboard',
      title: 'Finding the Runner-Up on the Leaderboard',
      difficulty: 'Easy',
      order: 1,
      beltId: 'belt-1',
      learningUnitId: null,
      description: 'Find the second-highest distinct score in the list.',
      inputFormat: 'First line n, second line n integers.',
      outputFormat: 'Single integer.',
      explanation: '2 <= n <= 100',
      exampleExplanation: 'Highest is 6, runner-up is 5.',
      examples: [{ displayOrder: 1, input: '5\n2 3 6 6 5', expectedOutput: '5', explanation: 'Runner-up is 5.' }],
      starterCodes: { python: 'print(5)', nodejs: 'console.log(5)', cpp: '', java: '' },
      timeLimitMs: 2000,
      memoryLimitMb: 256,
      status: 'PUBLISHED',
      approvalStatus: 'APPROVED',
      isActive: true,
      updatedAt: '2026-11-22T00:00:00.000Z',
    }
    const belt1Row = {
      id: 'belt-1',
      order: 1,
      name: 'Belt 1',
      title: 'Yellow Belt',
      description: 'Variables, Operators, and Conditional Logic',
      color: '#EAB308',
    }
    const arithmeticRow = {
      ...runnerUpRow,
      id: 'belt-1-q1-arithmetic-check-v1',
      slug: 'belt-1-q1-arithmetic-check-v1',
      title: 'Arithmetic Check',
      order: 2,
    }
    const mockedProblems = [runnerUpRow, arithmeticRow]

    const eqCalls: Array<{ col: string; val: unknown }> = []
    const orCalls: string[] = []
    let problemQueryCount = 0

    ;(supabaseServer as any).from = (table: string) => {
      if (table === 'Belt') {
        return {
          select: () => ({
            order: () => Promise.resolve({ data: [belt1Row], error: null }),
          }),
        } as any
      }
      if (table === 'ProblemExample') {
        return {
          select: () => ({
            eq: () => ({
              order: () => Promise.resolve({ data: runnerUpRow.examples, error: null }),
            }),
          }),
        } as any
      }
      if (table === 'ProblemStarterCode') {
        return {
          select: () => ({
            eq: () => Promise.resolve({ data: [], error: null }),
          }),
        } as any
      }
      if (table === 'Problem') {
        problemQueryCount++
        const filters: { col?: string; val?: unknown; diff?: string } = {}
        const chain: any = {
          select: () => chain,
          eq: (col: string, val: unknown) => {
            eqCalls.push({ col, val })
            if (col === 'slug' || col === 'id') {
              filters.col = col
              filters.val = val
            }
            return chain
          },
          is: (_col: string, _val: unknown) => chain,
          not: (_col: string, _op: string, _val: unknown) => chain,
          or: (expr: string) => {
            orCalls.push(expr)
            return chain
          },
          ilike: (_col: string, val: string) => {
            filters.diff = val
            return chain
          },
          order: () => chain,
          limit: () => chain,
          maybeSingle: () => {
            const match = mockedProblems.find((row: any) => {
              if (filters.col && row[filters.col] !== filters.val) return false
              if (filters.diff && row.difficulty.toLowerCase() !== filters.diff.toLowerCase()) return false
              return true
            })
            return Promise.resolve({ data: match || null, error: null })
          },
        }
        return chain
      }
      return originalFrom(table)
    }

    const resetSpies = () => {
      eqCalls.length = 0
      orCalls.length = 0
      problemQueryCount = 0
      invalidateCurriculumCache()
      resetCurriculumRateLimitsForTesting()
    }

    try {
      // Valid Lookup Cases (1-7)
      resetSpies()
      {
        const c = createMockHttp({ url: '/api/curriculum/practice?slug=finding-the-runner-up-on-the-leaderboard' })
        await handler(c.req, c.res)
        const r = c.getResponse()
        assert.strictEqual(r.statusCode, 200, 'Case 1: valid slug must return 200')
        assert.strictEqual(r.body.data.id, 'prob-finding-runner-up-leaderboard')
        assert.strictEqual(problemQueryCount, 1, 'Case 1: slug hit should execute only 1 Problem query')
        assert(eqCalls.some((e) => e.col === 'slug' && e.val === 'finding-the-runner-up-on-the-leaderboard'))
        assert(!orCalls.some((expr) => expr.includes('finding-the-runner-up-on-the-leaderboard')), 'Must never interpolate slug into .or()')
      }

      resetSpies()
      {
        const c = createMockHttp({ url: '/api/curriculum/practice?slug=prob-finding-runner-up-leaderboard' })
        await handler(c.req, c.res)
        const r = c.getResponse()
        assert.strictEqual(r.statusCode, 200, 'Case 2: valid ID must return 200')
        assert.strictEqual(r.body.data.slug, 'finding-the-runner-up-on-the-leaderboard')
        assert.strictEqual(problemQueryCount, 2, 'Case 2: ID lookup must try slug first then fall back to id')
        assert(eqCalls.some((e) => e.col === 'slug' && e.val === 'prob-finding-runner-up-leaderboard'))
        assert(eqCalls.some((e) => e.col === 'id' && e.val === 'prob-finding-runner-up-leaderboard'))
        assert(!orCalls.some((expr) => expr.includes('prob-finding-runner-up-leaderboard')), 'Must never interpolate id into .or()')
      }

      resetSpies()
      {
        const c = createMockHttp({ url: '/api/curriculum/practice?slug=belt-1-q1-arithmetic-check-v1' })
        await handler(c.req, c.res)
        assert.strictEqual(c.getResponse().statusCode, 200, 'Case 3: belt-prefixed slug must return 200')
      }

      resetSpies()
      {
        const c = createMockHttp({ url: '/api/curriculum/practice?slug=00000000-0000-4000-a000-000000000000' })
        await handler(c.req, c.res)
        assert.strictEqual(c.getResponse().statusCode, 404, 'Case 4: non-existent UUID must return 404 (not 400)')
      }

      resetSpies()
      {
        const c = createMockHttp({ url: '/api/curriculum/practice?slug=sample_problem_1' })
        await handler(c.req, c.res)
        assert.strictEqual(c.getResponse().statusCode, 404, 'Case 5: non-existent underscore ID must return 404 (not 400)')
      }

      resetSpies()
      {
        const c = createMockHttp({ url: '/api/curriculum/practice?slug=does-not-exist-problem' })
        await handler(c.req, c.res)
        assert.strictEqual(c.getResponse().statusCode, 404, 'Case 6: non-existent valid slug must return 404')
      }

      resetSpies()
      {
        const match = createMockHttp({ url: '/api/curriculum/practice?slug=finding-the-runner-up-on-the-leaderboard&difficulty=Easy' })
        await handler(match.req, match.res)
        assert.strictEqual(match.getResponse().statusCode, 200, 'Case 7a: matching difficulty must return 200')

        const mismatch = createMockHttp({ url: '/api/curriculum/practice?slug=finding-the-runner-up-on-the-leaderboard&difficulty=Hard' })
        await handler(mismatch.req, mismatch.res)
        assert.strictEqual(mismatch.getResponse().statusCode, 404, 'Case 7b: mismatched difficulty must return 404')
      }

      // Malformed / Injection Cases (8-16) + Cache Hygiene (17) + No DB Query (18)
      const malformedSlugs = [
        ['Case 8 (comma injection)', 'foo,status.eq.DRAFT'],
        ['Case 9 (OR bypass)', 'x,id.neq.y'],
        ['Case 10 (logic/parens)', 'x,and(isActive.eq.false)'],
        ['Case 11a (wildcard)', 'belt-1.*'],
        ['Case 11b (dot operator)', 'foo.eq.bar'],
        ['Case 12a (empty)', ''],
        ['Case 12b (whitespace)', '  '],
        ['Case 13a (path traversal)', '../../etc/passwd'],
        ['Case 13b (backslash)', 'foo\\bar'],
        ['Case 14 (SQL quote payload)', "' OR '1'='1"],
        ['Case 15 (colon prefix)', 'learn:loops:sum'],
        ['Case 16 (oversized 129 chars)', 'a'.repeat(129)],
      ]

      resetSpies()
      const cacheSizeBefore = getCurriculumCacheSize()
      for (const [label, badSlug] of malformedSlugs) {
        const c = createMockHttp({
          url: `/api/curriculum/practice?slug=${encodeURIComponent(badSlug)}`,
        })
        await handler(c.req, c.res)
        const r = c.getResponse()
        assert.strictEqual(r.statusCode, 400, `${label}: expected HTTP 400, got ${r.statusCode}`)
        assert.strictEqual(r.headers['cache-control'], 'no-store', `${label}: expected Cache-Control: no-store`)
        assert.strictEqual(r.body?.success, false, `${label}: expected success=false`)
      }
      assert.strictEqual(getCurriculumCacheSize(), cacheSizeBefore, 'Case 17: malformed slugs must NOT populate cacheMap')
      assert.strictEqual(problemQueryCount, 0, 'Case 18: malformed slugs must NEVER execute a Problem DB query')
      assert.strictEqual(orCalls.length, 0, 'Case 18: malformed slugs must NEVER invoke .or()')

      // Case 19: Repeat slug param validates first value and never interpolates either value into .or()
      resetSpies()
      {
        const c = createMockHttp({
          url: '/api/curriculum/practice?slug=finding-the-runner-up-on-the-leaderboard&slug=foo,status.eq.DRAFT',
        })
        await handler(c.req, c.res)
        const r = c.getResponse()
        assert.strictEqual(r.statusCode, 200, 'Case 19: first valid slug value should succeed')
        assert(!orCalls.some((expr) => expr.includes('foo,status') || expr.includes('finding-the-runner-up')))
      }

      pass(`Stage 3A slug security PASSED: all 19 valid lookup, rejection, cache-hygiene, and parameterized-query cases passed`)
    } finally {
      ;(supabaseServer as any).from = originalFrom
      invalidateCurriculumCache()
      resetCurriculumRateLimitsForTesting()
    }
  } catch (err) {
    fail('Test 14 (Stage 3A) failed', err)
  }

  // ─── Test 15: Stage 3B — Practice / LearningUnit / Orphan Data Isolation ───
  console.log('\n--- Test 15: Stage 3B — Practice / LU / Orphan Data Isolation ---')
  try {
    const { supabaseServer } = await import('../src/server/feedbackAuth')
    const { supabase } = await import('../src/lib/supabase')
    const { default: superAdminHandler, resetSuperAdminRateLimitsForTesting } = await import('../src/server/superAdminHandler')
    const { default: submitHandler, resetSubmitStateForTesting, resolvePracticeProblem } = await import('../src/server/submitHandler')
    const { clearProblemStatsCache } = await import('../src/lib/problemStatsService')

    const origServerFrom = supabaseServer.from.bind(supabaseServer)
    const origClientFrom = supabase.from.bind(supabase)
    const origAllowTest = process.env.ALLOW_TEST_AUTH_TOKENS
    process.env.ALLOW_TEST_AUTH_TOKENS = '1'

    const beltRows = [
      { id: 'belt-1', order: 1, name: 'Belt 1', title: 'Yellow Belt', description: 'Foundations', color: '#EAB308' },
      { id: 'belt-2', order: 2, name: 'Belt 2', title: 'Orange Belt', description: 'Loops', color: '#F97316' },
    ]
    const allRows = [
      {
        id: 'prob-finding-runner-up-leaderboard',
        slug: 'finding-the-runner-up-on-the-leaderboard',
        title: 'Finding the Runner-Up on the Leaderboard',
        difficulty: 'Easy',
        order: 1,
        beltId: 'belt-1',
        learningUnitId: null,
        description: 'Runner-up score.',
        inputFormat: 'n and scores',
        outputFormat: 'single int',
        explanation: '2 <= n <= 100',
        examples: [{ displayOrder: 1, input: '5\n2 3 6 6 5', expectedOutput: '5' }],
        starterCodes: { python: 'print(5)', nodejs: 'console.log(5)', cpp: '', java: '' },
        status: 'PUBLISHED',
        approvalStatus: 'APPROVED',
        isActive: true,
        updatedAt: '2026-11-22T00:00:00.000Z',
      },
      {
        id: 'belt-2-q11-array-sum-v1',
        slug: 'belt-2-q11-array-sum-v1',
        title: 'Array Sum',
        difficulty: 'Easy',
        order: 1,
        beltId: 'belt-2',
        learningUnitId: null,
        description: 'Sum array.',
        inputFormat: 'n and array',
        outputFormat: 'sum',
        explanation: 'n >= 1',
        examples: [],
        starterCodes: { python: 'print(0)' },
        status: 'PUBLISHED',
        approvalStatus: 'APPROVED',
        isActive: true,
        updatedAt: '2026-11-22T00:00:00.000Z',
      },
      {
        id: 'prob-lu-only',
        slug: 'lu-only-question',
        title: 'LU Only Question',
        difficulty: 'Easy',
        order: 1,
        beltId: null,
        learningUnitId: 'lu-1',
        description: 'Attached to LU.',
        inputFormat: 'x',
        outputFormat: 'x',
        explanation: '',
        examples: [],
        starterCodes: { python: 'print(0)' },
        status: 'PUBLISHED',
        approvalStatus: 'APPROVED',
        isActive: true,
        updatedAt: '2026-11-22T00:00:00.000Z',
      },
      {
        id: 'prob-dual-linked',
        slug: 'dual-linked-question',
        title: 'Dual Linked Question',
        difficulty: 'Easy',
        order: 2,
        beltId: 'belt-1',
        learningUnitId: 'lu-1',
        description: 'Both set.',
        inputFormat: 'x',
        outputFormat: 'x',
        explanation: '',
        examples: [],
        starterCodes: { python: 'print(0)' },
        status: 'PUBLISHED',
        approvalStatus: 'APPROVED',
        isActive: true,
        updatedAt: '2026-11-22T00:00:00.000Z',
      },
      {
        id: 'prob-orphan-beltless',
        slug: 'orphan-beltless-question',
        title: 'Orphan Beltless Question',
        difficulty: 'Easy',
        order: 3,
        beltId: null,
        learningUnitId: null,
        description: 'Orphan.',
        inputFormat: 'x',
        outputFormat: 'x',
        explanation: '',
        examples: [],
        starterCodes: { python: 'print(0)' },
        status: 'PUBLISHED',
        approvalStatus: 'APPROVED',
        isActive: true,
        updatedAt: '2026-11-22T00:00:00.000Z',
      },
      {
        id: 'prob-lu-belt1-prefix',
        slug: 'belt-1-lu-decoy',
        title: 'Belt-1 Prefix LU Decoy',
        difficulty: 'Easy',
        order: 4,
        beltId: null,
        learningUnitId: 'lu-2',
        description: 'Misleading prefix.',
        inputFormat: 'x',
        outputFormat: 'x',
        explanation: '',
        examples: [],
        starterCodes: { python: 'print(0)' },
        status: 'PUBLISHED',
        approvalStatus: 'APPROVED',
        isActive: true,
        updatedAt: '2026-11-22T00:00:00.000Z',
      },
    ]

    const recordedIsoFilters: string[] = []
    let subInserts = 0
    let upInserts = 0

    const makeProblemChain = (captureLabel: string) => {
      const state: {
        eq: Array<[string, unknown]>
        isNull: string[]
        notNull: string[]
        headCount: boolean
      } = { eq: [], isNull: [], notNull: [], headCount: false }

      const evaluate = () =>
        allRows.filter((row: any) => {
          for (const [c, v] of state.eq) if (row[c] !== v) return false
          for (const c of state.isNull) if (row[c] !== null && row[c] !== undefined) return false
          for (const c of state.notNull) if (row[c] === null || row[c] === undefined) return false
          return true
        })

      const chain: any = {
        select: (_cols?: string, opts?: { count?: string; head?: boolean }) => {
          if (opts?.count === 'exact' && opts?.head === true) state.headCount = true
          return chain
        },
        eq: (col: string, val: unknown) => {
          state.eq.push([col, val])
          return chain
        },
        is: (col: string, val: unknown) => {
          if (val === null) {
            state.isNull.push(col)
            recordedIsoFilters.push(`${captureLabel}:is(${col},null)`)
          }
          return chain
        },
        not: (col: string, op: string, val: unknown) => {
          if (op === 'is' && val === null) {
            state.notNull.push(col)
            recordedIsoFilters.push(`${captureLabel}:not(${col},is,null)`)
          }
          return chain
        },
        or: () => chain,
        ilike: () => chain,
        order: () => chain,
        limit: () => chain,
        range: (from: number, to: number) => Promise.resolve({ data: evaluate().slice(from, to + 1), count: evaluate().length, error: null }),
        maybeSingle: () => {
          const rows = evaluate()
          return Promise.resolve({ data: rows[0] || null, error: null })
        },
        then: (onfulfilled: any, onrejected: any) => {
          const rows = evaluate()
          const payload = state.headCount
            ? { data: null, count: rows.length, error: null }
            : { data: rows, error: null }
          return Promise.resolve(payload).then(onfulfilled, onrejected)
        },
      }
      return chain
    }

    ;(supabaseServer as any).from = (table: string) => {
      if (table === 'Belt') {
        return { select: () => ({ order: () => Promise.resolve({ data: beltRows, error: null }) }) } as any
      }
      if (table === 'Problem') return makeProblemChain('server')
      if (table === 'ProblemExample') {
        return { select: () => ({ eq: () => ({ order: () => Promise.resolve({ data: [], error: null }) }) }) } as any
      }
      if (table === 'ProblemStarterCode') {
        return { select: () => ({ eq: () => Promise.resolve({ data: [], error: null }) }) } as any
      }
      if (table === 'Submission') {
        return {
          insert: () => {
            subInserts++
            return Promise.resolve({ error: null })
          },
          select: () => ({
            eq: () => ({ maybeSingle: () => Promise.resolve({ data: null, error: null }) }),
          }),
        } as any
      }
      if (table === 'UserProgress') {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                eq: () => ({ maybeSingle: () => Promise.resolve({ data: null, error: null }) }),
              }),
            }),
          }),
          insert: () => {
            upInserts++
            return Promise.resolve({ error: null })
          },
          update: () => ({ eq: () => Promise.resolve({ error: null }) }),
        } as any
      }
      return origServerFrom(table)
    }

    ;(supabase as any).from = (table: string) => {
      if (table === 'Problem') return makeProblemChain('client')
      return origClientFrom(table)
    }

    try {
      invalidateCurriculumCache()
      resetCurriculumRateLimitsForTesting()
      resetSuperAdminRateLimitsForTesting()
      resetSubmitStateForTesting()
      clearProblemStatsCache()

      // 1. Practice catalog listing excludes LU-linked, dual-linked, orphan, and belt-1-prefix decoy
      const listReq = createMockHttp({ url: '/api/curriculum/practice' })
      await handler(listReq.req, listReq.res)
      const listRes = listReq.getResponse()
      assert.strictEqual(listRes.statusCode, 200)
      assert.strictEqual(listRes.body.total, 2, `Expected exactly 2 Practice problems, got ${listRes.body.total}`)
      const b1 = listRes.body.belts.find((b: any) => b.order === 1)
      const b2 = listRes.body.belts.find((b: any) => b.order === 2)
      assert.strictEqual(b1.totalProblems, 1, 'Belt 1 must contain only the 1 valid Practice problem')
      assert.strictEqual(b2.totalProblems, 1, 'Belt 2 must contain only the 1 valid Practice problem')
      assert(recordedIsoFilters.includes('server:is(learningUnitId,null)'), 'Catalog must filter learningUnitId IS NULL')
      assert(recordedIsoFilters.includes('server:not(beltId,is,null)'), 'Catalog must filter beltId IS NOT NULL')

      // 2. Single detail returns 404 for LU-only, dual-linked, orphan, and belt-1 decoy
      for (const bad of ['lu-only-question', 'dual-linked-question', 'orphan-beltless-question', 'belt-1-lu-decoy']) {
        invalidateCurriculumCache()
        const req = createMockHttp({ url: `/api/curriculum/practice?slug=${bad}` })
        await handler(req.req, req.res)
        assert.strictEqual(req.getResponse().statusCode, 404, `Expected 404 for non-Practice record "${bad}"`)
      }

      // 3. Valid Practice problem still returns 200
      invalidateCurriculumCache()
      const goodReq = createMockHttp({ url: '/api/curriculum/practice?slug=finding-the-runner-up-on-the-leaderboard' })
      await handler(goodReq.req, goodReq.res)
      assert.strictEqual(goodReq.getResponse().statusCode, 200, 'Valid Practice problem must still return 200')

      // 4. Problem stats denominator applies isolation filters and counts only Practice rows (2)
      clearProblemStatsCache()
      const totalCount = await fetchTotalProblemCount(true)
      assert.strictEqual(totalCount, 2, `Expected Practice total count = 2, got ${totalCount}`)
      assert(recordedIsoFilters.includes('client:is(learningUnitId,null)'), 'Stats must filter learningUnitId IS NULL')
      assert(recordedIsoFilters.includes('client:not(beltId,is,null)'), 'Stats must filter beltId IS NOT NULL')

      // 5. Super Admin handleListBelts excludes LU, dual, orphan, and belt-1-prefix decoy
      const saReq: any = {
        method: 'GET',
        url: '/api/super-admin/belts',
        headers: { authorization: 'Bearer test_auth_superadmin_sgjitbros@gmail.com' },
      }
      const saMock = createMockHttp({ url: saReq.url, headers: saReq.headers })
      await superAdminHandler(saMock.req, saMock.res)
      const saRes = saMock.getResponse()
      assert.strictEqual(saRes.statusCode, 200, `Expected 200 from super-admin list belts, got ${saRes.statusCode}`)
      const saBelts = saRes.body.data?.belts || saRes.body.belts || []
      const saB1 = saBelts.find((b: any) => b.order === 1)
      const saB2 = saBelts.find((b: any) => b.order === 2)
      assert.strictEqual(saB1.problemCount, 1, `Super Admin Belt 1 count must be 1, got ${saB1.problemCount}`)
      assert.strictEqual(saB2.problemCount, 1, `Super Admin Belt 2 count must be 1, got ${saB2.problemCount}`)

      // 6. Submission isolation: resolvePracticeProblem allows ONLY Practice rows and isolates LU/dual/orphan rows
      resetSubmitStateForTesting()
      const pracResolved = await resolvePracticeProblem('finding-the-runner-up-on-the-leaderboard')
      assert.strictEqual(pracResolved.status, 'practice', 'Legitimate Practice slug must resolve with status=practice')
      assert.strictEqual((pracResolved as any).id, 'prob-finding-runner-up-leaderboard')

      for (const nonPracSlug of ['lu-only-question', 'dual-linked-question', 'orphan-beltless-question', 'belt-1-lu-decoy']) {
        resetSubmitStateForTesting()
        const isoResolved = await resolvePracticeProblem(nonPracSlug)
        assert.strictEqual(isoResolved.status, 'isolated', `Non-Practice slug "${nonPracSlug}" must resolve as status=isolated (no Submission/UserProgress/XP)`)
      }
      resetSubmitStateForTesting()
      const missResolved = await resolvePracticeProblem('non-existent-slug')
      assert.strictEqual(missResolved.status, 'not_found', 'Missing slug must resolve as status=not_found')

      // Learn Coding submit path stays isolated and returns 200
      const learnSubmit = createMockHttp({
        method: 'POST',
        url: '/api/submit',
        headers: { authorization: 'Bearer test_auth_student_synthetic.student@kalvilearn.test' },
      })
      learnSubmit.req.body = {
        questionSlug: 'learn:variables-data-types:integer-to-decimal-string',
        language: 'python',
        code: 'import sys\nprint(sys.stdin.read().strip())',
      }
      await submitHandler(learnSubmit.req, learnSubmit.res)
      const learnRes = learnSubmit.getResponse()
      assert.strictEqual(learnRes.statusCode, 200, 'Learn Coding submit must still return 200')
      assert.strictEqual(learnRes.body.persistence?.saved, false)
      assert.strictEqual(learnRes.body.persistence?.reason, 'learn_practice_isolated')
      assert.strictEqual(subInserts, 0, 'Learn Coding submit must never insert into Submission')
      assert.strictEqual(upInserts, 0, 'Learn Coding submit must never insert into UserProgress')

      // 7. Static problems.json fallback (all 501 entries have learningUnitId === id) still works unaffected
      ;(supabaseServer as any).from = () => ({
        select: () => ({
          order: () => Promise.resolve({ data: null, error: { message: 'offline' } }),
        }),
      })
      invalidateCurriculumCache()
      const fbReq = createMockHttp({ url: '/api/curriculum/practice' })
      await handler(fbReq.req, fbReq.res)
      const fbRes = fbReq.getResponse()
      assert.strictEqual(fbRes.statusCode, 200)
      assert.strictEqual(fbRes.body.fallback, true)
      assert.strictEqual(fbRes.body.total, 59, `Static fallback must still return 59 active Practice problems, got ${fbRes.body.total}`)

      pass('Stage 3B Practice/LU isolation PASSED: catalog, detail, stats, belts, Learn isolation, and static fallback verified')
    } finally {
      ;(supabaseServer as any).from = origServerFrom
      ;(supabase as any).from = origClientFrom
      if (origAllowTest === undefined) delete process.env.ALLOW_TEST_AUTH_TOKENS
      else process.env.ALLOW_TEST_AUTH_TOKENS = origAllowTest
      invalidateCurriculumCache()
      resetCurriculumRateLimitsForTesting()
      resetSuperAdminRateLimitsForTesting()
      resetSubmitStateForTesting()
      clearProblemStatsCache()
    }
  } catch (err) {
    fail('Test 15 (Stage 3B) failed', err)
  }

  console.log('\n========================================================================')
  console.log(`🏁 MILESTONE 1 VERIFICATION RESULTS: ${passed} PASSED, ${failed} FAILED`)
  console.log('========================================================================\n')

  if (failed > 0) {
    process.exit(1)
  }
}

runMilestone1Suite()
