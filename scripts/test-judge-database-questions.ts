/**
 * The judge reads tests from the database first. Every question students can open must stay runnable, whatever its number
 * of tests, and questions an admin took offline must not be. Runs on the in-memory database, without network access.
 */
import assert from 'assert'

async function main() {
  const { supabaseServer } = await import('../src/server/feedbackAuth')
  const { installMockSupabaseServer } = await import('./mockDatabase')
  const { resolveQuestionAsync, invalidateJudgeSuiteCache, getServerTests } = await import('../src/server/judge/testRepository')
  const { executeQuestion } = await import('../src/server/executeService')
  const { resolvePracticeProblem, resetSubmitStateForTesting } = await import('../src/server/submitHandler')
  const { setPracticeArchiveEnabled } = await import('../src/lib/featureFlags')
  const { LEARN_CODING_TOPICS, getLearnQuestionsByTopic } = await import('../src/data/learn/coding')
  const server = supabaseServer as any
  const db: any = installMockSupabaseServer(server)

  let passed = 0
  let failed = 0
  async function check(name: string, fn: () => Promise<void>) {
    db.Problem.length = 0
    db.ProblemTestCase.length = 0
    db.TestCase.length = 0
    invalidateJudgeSuiteCache()
    resetSubmitStateForTesting()
    setPracticeArchiveEnabled(false)
    try {
      await fn()
      passed++
      console.log(`  ✓ ${name}`)
    } catch (err: any) {
      failed++
      console.error(`  ✗ ${name}\n    ${err.message}`)
    }
  }

  const ACTIVE = 'belt-1-q1-arithmetic-check-v1'
  const ARCHIVED = 'belt-1-q11-arithmetic-check-v2'
  const SOLUTION = "const [a, b, c] = require('fs').readFileSync(0, 'utf8').trim().split(/\\s+/).map(Number)\nconsole.log((a + b) * c - b)"
  const add = (row: any) =>
    db.Problem.push({ id: `id-${row.slug}`, title: row.slug, beltId: 'belt-1', learningUnitId: null, isActive: true, status: 'PUBLISHED', approvalStatus: 'APPROVED', canonicalProblemId: null, ...row })
  const addTests = (slug: string, visible: number, hidden: number, table = 'ProblemTestCase') => {
    for (let i = 0; i < visible + hidden; i++) {
      const order = table === 'TestCase' ? { testIndex: i + 1 } : { displayOrder: i + 1 }
      db[table].push({ id: `${slug}-${i}`, problemId: `id-${slug}`, ...order, input: `${i} 2 3`, expectedOutput: String((i + 2) * 3 - 2), isHidden: i >= visible })
    }
  }
  const submit = (questionSlug: string) => executeQuestion({ questionSlug, language: 'nodejs', code: SOLUTION, mode: 'submit' })
  const count = async (slug: string) => {
    const r = await resolveQuestionAsync(slug)
    return 'suite' in r ? r.suite.testCases.length : r.error
  }
  async function withDatabaseDown(fn: () => Promise<void>) {
    const original = server.from
    let queries = 0
    server.from = () => {
      queries++
      const q: any = { select: () => q, eq: () => q, order: () => q, maybeSingle: async () => ({ data: null, error: { message: 'down' } }) }
      return q
    }
    try {
      await fn()
    } finally {
      server.from = original
    }
    return queries
  }

  console.log('\n--- 1. Number of tests ---')
  for (const [visible, hidden] of [[2, 2], [1, 0], [3, 7], [4, 12]]) {
    await check(`a database question with ${visible} visible and ${hidden} hidden tests is judged and can be credited`, async () => {
      add({ slug: 'made-by-admin' })
      addTests('made-by-admin', visible, hidden)
      const res = await submit('made-by-admin')
      assert.deepEqual([res.status, res.passed, res.total], ['ACCEPTED', visible + hidden, visible + hidden])
      const run = await executeQuestion({ questionSlug: 'made-by-admin', language: 'nodejs', code: SOLUTION, mode: 'run' })
      assert.equal(run.total, visible)
      const slug = String(res.questionId).replace(/^(practice|coding|learn):/, '')
      assert.equal((await resolvePracticeProblem(slug)).status, 'practice')
    })
  }
  await check('tests edited in the database replace the built-in ones', async () => {
    add({ slug: ACTIVE })
    addTests(ACTIVE, 2, 3)
    assert.deepEqual([(await submit(ACTIVE)).status, await count(ACTIVE)], ['ACCEPTED', 5])
  })
  await check('tests stored only in the older table are used', async () => {
    add({ slug: ACTIVE })
    addTests(ACTIVE, 2, 4, 'TestCase')
    assert.equal(await count(ACTIVE), 6)
  })

  console.log('\n--- 2. No tests in the database ---')
  await check('the built-in tests are used when the question has none, by slug and by id', async () => {
    add({ slug: ACTIVE })
    assert.equal((await submit(ACTIVE)).status, 'ACCEPTED')
    assert.equal(await count(`practice:${ACTIVE}`), 10)
    assert.equal(await count(`id-${ACTIVE}`), 10)
  })
  await check('a question without tests anywhere is still not found', async () => {
    add({ slug: 'made-by-admin' })
    assert.equal(await count('made-by-admin'), 'not_found')
  })

  console.log('\n--- 3. Archived and offline questions ---')
  await check('archived duplicates run while Practice still shows them', async () => {
    add({ slug: ARCHIVED, isActive: false, status: 'ARCHIVED', canonicalProblemId: ACTIVE })
    assert.equal((await submit(ARCHIVED)).status, 'ACCEPTED')
    addTests(ARCHIVED, 1, 1)
    assert.equal(await count(ARCHIVED), 2)
  })
  await check('archived duplicates stop running once the practice archive is on', async () => {
    setPracticeArchiveEnabled(true)
    add({ slug: ARCHIVED, isActive: false, status: 'ARCHIVED', canonicalProblemId: ACTIVE })
    assert.equal(await count(ARCHIVED), 'not_found')
  })
  for (const row of [
    { slug: ACTIVE, isActive: false, status: 'DRAFT' },
    { slug: ACTIVE, isActive: false, status: 'ARCHIVED' },
    { slug: ARCHIVED, isActive: false, status: 'DRAFT', canonicalProblemId: ACTIVE },
    { slug: ARCHIVED, isActive: false, status: 'PENDING_REVIEW', canonicalProblemId: ACTIVE },
  ]) {
    await check(`taken offline by an admin (${row.status}${row.canonicalProblemId ? ', duplicate' : ''}) stays blocked`, async () => {
      add(row)
      addTests(row.slug, 3, 7)
      assert.equal(await count(row.slug), 'not_found')
    })
  }

  console.log('\n--- 4. Database outage ---')
  await check('every Learn question has built-in tests, and reports an outage instead of using them', async () => {
    const ids = LEARN_CODING_TOPICS.flatMap((t: any) => getLearnQuestionsByTopic(t.slug || t.id)).map((q: any) => q.id)
    assert.ok(ids.length > 400)
    for (const id of ids) assert.equal(typeof (await count(id)), 'number', id)
    invalidateJudgeSuiteCache()
    await withDatabaseDown(async () => {
      for (const id of ids) assert.equal(await count(id), 'db_unavailable', id)
    })
  })
  await check('Practice reports an outage instead of judging against possibly outdated tests', async () => {
    await withDatabaseDown(async () => assert.equal(await count(ACTIVE), 'db_unavailable'))
  })
  await check('the built-in practice bank must still have 3 visible and 7 hidden tests', async () => {
    const suite = getServerTests(ACTIVE)!
    assert.deepEqual([suite.visibleCount, suite.hiddenCount, suite.fromDatabase], [3, 7, undefined])
  })

  console.log(`\nJUDGE DATABASE QUESTIONS: ${passed} PASSED, ${failed} FAILED`)
  process.exit(failed ? 1 : 0)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
