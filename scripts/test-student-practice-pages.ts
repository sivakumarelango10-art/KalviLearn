/**
 * The Practice pages show the questions in the database. Admin edits must reach students, no question may disappear by
 * accident, hidden tests must never leave the server, and the pages must always agree with the judge about which questions
 * are open. Runs on the in-memory database, without network access.
 */
import assert from 'assert'

async function main() {
  const { supabaseServer } = await import('../src/server/feedbackAuth')
  const { installMockSupabaseServer } = await import('./mockDatabase')
  const { default: handler, invalidateCurriculumCache } = await import('../src/server/curriculumHandler')
  const { resolveQuestionAsync, invalidateJudgeSuiteCache, listAllQuestionIds } = await import('../src/server/judge/testRepository')
  const { setPracticeArchiveEnabled } = await import('../src/lib/featureFlags')
  const { getBuiltInCatalog } = await import('../src/lib/builtInPractice')
  const { getCurriculum, SUPPORTED_LANGUAGES } = await import('../src/data/curriculum/index')
  const client = await import('../src/lib/practiceCatalog')
  const { fetchTotalProblemCount, fetchAuthoritativeBeltsWithProblems, clearProblemStatsCache } = await import('../src/lib/problemStatsService')
  const server = supabaseServer as any
  const db: any = installMockSupabaseServer(server)

  async function call(query = '', headers: Record<string, string> = {}) {
    const sent: any = { headers: {}, status: 200, text: '' }
    const res: any = {
      statusCode: 200,
      setHeader: (k: string, v: string) => (sent.headers[k.toLowerCase()] = v),
      getHeader: (k: string) => sent.headers[k.toLowerCase()],
      end: (text?: string) => (sent.text = text || ''),
    }
    await handler({ method: 'GET', url: `/api/curriculum/practice?view=student${query}`, headers } as any, res)
    return { status: res.statusCode, headers: sent.headers, text: sent.text, body: sent.text ? JSON.parse(sent.text) : null }
  }
  const list = async () => (await call()).body.data.belts.flatMap((b: any) => b.problems)
  const listed = async (slug: string) => (await list()).find((p: any) => p.slug === slug)
  const open = (slug: string) => call(`&slug=${slug}`)

  // The browser side, talking to the real handler.
  let serverIsUp = true
  let requests = 0
  const realFetch = globalThis.fetch
  function openBrowser() {
    ;(globalThis as any).window = {}
    globalThis.fetch = (async (url: string) => {
      requests++
      if (!serverIsUp) throw new TypeError('Failed to fetch')
      const r = await call(String(url).split('view=student')[1])
      return new Response(r.text, { status: r.status })
    }) as any
  }
  function closeBrowser() {
    delete (globalThis as any).window
    globalThis.fetch = realFetch
  }

  const forget = () => {
    invalidateCurriculumCache()
    invalidateJudgeSuiteCache()
    client.clearPracticeCatalogCache()
    clearProblemStatsCache()
  }
  let passed = 0
  let failed = 0
  async function check(name: string, fn: () => Promise<void>) {
    for (const table of ['Problem', 'ProblemTestCase', 'TestCase', 'ProblemExample', 'ProblemStarterCode', 'Belt']) db[table].length = 0
    for (const b of getBuiltInCatalog().belts) db.Belt.push({ id: `uuid-${b.order}`, order: b.order, name: b.name, title: b.title, description: b.description, color: b.color })
    forget()
    setPracticeArchiveEnabled(false)
    serverIsUp = true
    requests = 0
    try {
      await fn()
      passed++
      console.log(`  ✓ ${name}`)
    } catch (err: any) {
      failed++
      console.error(`  ✗ ${name}\n    ${err.message}`)
    } finally {
      closeBrowser()
    }
  }
  async function withDatabaseDown(fn: () => Promise<void>) {
    const original = server.from
    server.from = () => {
      const answer = { data: null, error: { message: 'down' } }
      const q: any = { then: (ok: any) => ok(answer), maybeSingle: async () => answer }
      for (const m of ['select', 'eq', 'order', 'range']) q[m] = () => q
      return q
    }
    try {
      await fn()
    } finally {
      server.from = original
    }
  }

  const BUILT_IN = getBuiltInCatalog().belts.flatMap((b) => b.problems)
  const TOTAL = BUILT_IN.length
  const ACTIVE = 'belt-1-q1-arithmetic-check-v1'
  const ARCHIVED = 'belt-1-q11-arithmetic-check-v2'
  const add = (row: any) => {
    const problem = {
      id: `id-${row.slug}`, title: `Title of ${row.slug}`, description: 'From the database', inputFormat: 'in', outputFormat: 'out', difficulty: 'Easy',
      order: 1, beltId: 'uuid-1', learningUnitId: null, isActive: true, status: 'PUBLISHED', approvalStatus: 'APPROVED', canonicalProblemId: null,
      examples: [{ label: 'Example 1', input: '1', output: '2', explanation: 'why' }], starterCodes: { python: '# db python', javascript: '// db js' }, ...row,
    }
    db.Problem.push(problem)
    return problem
  }
  // A database that was filled from the built-in questions, like the live one.
  const addAllBuiltIn = () => {
    for (const belt of getBuiltInCatalog().belts) for (const p of belt.problems) add({ ...p, beltId: `uuid-${belt.order}` })
  }
  const edit = (slug: string, changes: any) => Object.assign(db.Problem.find((p: any) => p.slug === slug), changes)
  const addTests = (slug: string, cases: Array<[number, boolean]>) => {
    for (const [displayOrder, isHidden] of cases)
      db.ProblemTestCase.push({ id: `${slug}-${displayOrder}`, problemId: `id-${slug}`, displayOrder, isHidden, input: `${isHidden ? 'SECRET' : 'shown'}-in-${displayOrder}`, expectedOutput: `${isHidden ? 'SECRET' : 'shown'}-out-${displayOrder}` })
  }

  console.log('\n--- 1. Nothing changes for questions admins have not touched ---')
  await check('an empty database shows every built-in question, in the same order as before', async () => {
    const res = await call()
    assert.equal(res.body.fallback, undefined)
    for (const language of SUPPORTED_LANGUAGES) {
      const before = getCurriculum(language)
      const now = client.toLanguageCurriculum(res.body.data, language)
      const outline = (c: any) => c.belts.map((b: any) => [b.order, b.name, b.title, b.description, b.color, b.problems.map((p: any) => [p.order, p.slug, p.title, p.description, p.difficulty].join('|'))])
      assert.deepEqual(outline(now), outline(before))
    }
  })
  await check('every built-in question opens with the same text, code and tests as before', async () => {
    for (const language of SUPPORTED_LANGUAGES) {
      for (const belt of getCurriculum(language).belts) {
        for (const before of belt.problems) {
          const { body } = await open(before.slug)
          const { problem } = client.toWorkspaceQuestion(getBuiltInCatalog(), body.data, language)
          for (const key of ['slug', 'title', 'description', 'inputFormat', 'outputFormat', 'starterCode', 'beltName', 'beltColor', 'order', 'xp'] as const)
            assert.equal(problem[key], before[key], `${before.slug} ${key}`)
          const cases = (p: any) => p.testCases.map((t: any) => [t.testIndex, Boolean(t.isHidden), t.input ?? null, t.expectedOutput ?? null])
          assert.deepEqual(cases(problem), cases(before))
          assert.deepEqual(problem.examples, before.examples)
        }
      }
    }
  })
  await check('a database without practice questions still shows the built-in ones', async () => {
    add({ slug: 'learn-one', learningUnitId: 'LU-1' })
    add({ slug: 'no-belt', beltId: null })
    assert.equal((await list()).length, TOTAL)
    assert.equal((await open(ACTIVE)).status, 200)
  })
  await check('questions imported with their archived duplicates are all shown', async () => {
    for (const belt of getBuiltInCatalog().belts) for (const p of belt.problems) add({ ...p, beltId: `uuid-${belt.order}`, id: p.id, canonicalProblemId: p.slug === ARCHIVED ? ACTIVE : null, ...(p.slug === ARCHIVED ? { isActive: false, status: 'ARCHIVED' } : {}) })
    assert.deepEqual((await list()).map((p: any) => p.slug), BUILT_IN.map((p) => p.slug))
  })

  console.log('\n--- 2. Admin edits reach students ---')
  await check('students see exactly the questions in the database, and no built-in one beside them', async () => {
    addAllBuiltIn()
    const renamed = 'finding-the-runner-up-on-the-leaderboard'
    edit(renamed, { slug: 'renamed-by-admin' })
    const slugs = (await list()).map((p: any) => p.slug)
    assert.equal(slugs.length, TOTAL)
    assert.ok(slugs.includes('renamed-by-admin') && !slugs.includes(renamed))
    assert.equal((await open(renamed)).status, 404)
  })
  await check('a question deleted in Super Admin does not come back', async () => {
    addAllBuiltIn()
    db.Problem.splice(db.Problem.findIndex((p: any) => p.slug === ACTIVE), 1)
    assert.equal((await list()).length, TOTAL - 1)
    assert.deepEqual([await listed(ACTIVE), (await open(ACTIVE)).status], [undefined, 404])
  })
  await check('an edited title, description, belt and order are shown in the list', async () => {
    add({ slug: ACTIVE, title: 'New title', order: 99, beltId: 'uuid-2' })
    const { body } = await call()
    const belt2 = body.data.belts.find((b: any) => b.order === 2)
    assert.equal(belt2.problems.at(-1).title, 'New title')
    assert.equal(belt2.problems.at(-1).description, 'From the database')
    assert.equal((await list()).filter((p: any) => p.slug === ACTIVE).length, 1)
  })
  await check('the workspace gets the edited text, examples, starter code and tests', async () => {
    add({ slug: ACTIVE, title: 'New title' })
    addTests(ACTIVE, [[1, false], [2, true], [3, false], [4, true]])
    const { body } = await open(ACTIVE)
    const { problem, belt } = client.toWorkspaceQuestion((await call()).body.data, body.data, 'nodejs')
    assert.deepEqual([problem.title, problem.starterCode, belt.order], ['New title', '// db js', 1])
    assert.deepEqual(problem.examples, [{ input: '1', output: '2', explanation: 'why' }])
    assert.deepEqual(problem.testCases.map((t) => [t.testIndex, t.isHidden, t.input]), [[1, false, 'shown-in-1'], [2, true, undefined], [3, false, 'shown-in-3'], [4, true, undefined]])
  })
  await check('a new question is listed, opens, and has starter code in a language the admin left out', async () => {
    addAllBuiltIn()
    add({ slug: 'made-by-admin', order: 500 })
    addTests('made-by-admin', [[1, false]])
    assert.equal((await list()).length, TOTAL + 1)
    const { body } = await open('made-by-admin')
    const { problem } = client.toWorkspaceQuestion((await call()).body.data, body.data, 'cpp')
    assert.match(problem.starterCode, /#include/)
  })
  await check('an edited belt is shown', async () => {
    db.Belt[0].title = 'Renamed Belt'
    assert.equal((await call()).body.data.belts[0].title, 'Renamed Belt')
  })
  await check('a question stored without tests shows the built-in tests the judge uses', async () => {
    add({ slug: ACTIVE })
    assert.equal((await open(ACTIVE)).body.data.testCases.length, 10)
  })
  await check('all rows are read when the database holds more than one page of them', async () => {
    for (let i = 0; i < 1100; i++) add({ slug: `learn-${String(i).padStart(4, '0')}`, id: `a-${String(i).padStart(4, '0')}`, learningUnitId: 'LU', beltId: null })
    add({ slug: 'made-by-admin', id: 'z-last' })
    assert.deepEqual((await list()).map((p: any) => p.slug), ['made-by-admin'])
  })

  console.log('\n--- 3. Hidden tests ---')
  await check('hidden inputs and outputs never leave the server', async () => {
    add({ slug: ACTIVE })
    addTests(ACTIVE, [[1, false], [2, true], [3, true]])
    const text = (await open(ACTIVE)).text + (await call()).text
    assert.ok(!text.includes('SECRET'))
    for (const t of (await open(ACTIVE)).body.data.testCases.filter((t: any) => t.isHidden)) assert.deepEqual(Object.keys(t).sort(), ['isHidden', 'testIndex'])
  })

  console.log('\n--- 4. The pages and the judge agree ---')
  await check('the judge has built-in tests for every built-in question', async () => {
    const judged = new Set(listAllQuestionIds())
    assert.deepEqual(BUILT_IN.filter((p) => !judged.has(`practice:${p.slug}`)).map((p) => p.slug), [])
  })
  for (const archive of [false, true]) {
    await check(`every publication state is open or closed in both places (practice archive ${archive ? 'on' : 'off'})`, async () => {
      for (const slug of [ACTIVE, ARCHIVED, 'made-by-admin'])
        for (const status of ['PUBLISHED', 'DRAFT', 'PENDING_REVIEW', 'ARCHIVED', null])
          for (const isActive of [true, false])
            for (const canonicalProblemId of [null, 'somewhere-else']) {
              db.Problem.length = 0
              db.ProblemTestCase.length = 0
              forget()
              setPracticeArchiveEnabled(archive)
              add({ slug, status, isActive, canonicalProblemId })
              addTests(slug, [[1, false], [2, true]])
              const state = JSON.stringify({ slug, status, isActive, canonicalProblemId })
              const isJudged = 'suite' in (await resolveQuestionAsync(slug))
              assert.equal(Boolean(await listed(slug)), isJudged, `list ${state}`)
              assert.equal((await open(slug)).status === 200, isJudged, `open ${state}`)
            }
    })
  }
  await check('Learn questions and questions without a belt are not Practice questions', async () => {
    add({ slug: ACTIVE })
    add({ slug: 'learn-one', learningUnitId: 'LU-1' })
    add({ slug: 'no-belt', beltId: null })
    assert.deepEqual((await list()).map((p: any) => p.slug), [ACTIVE])
    assert.deepEqual([(await open('learn-one')).status, (await open('no-belt')).status], [404, 404])
  })
  await check('with the practice archive on, an archived duplicate opens the question that replaced it', async () => {
    setPracticeArchiveEnabled(true)
    assert.equal((await open(ARCHIVED)).body.data.slug, ACTIVE)
    add({ slug: ACTIVE })
    add({ slug: ARCHIVED, isActive: false, status: 'ARCHIVED', canonicalProblemId: ACTIVE })
    forget()
    assert.equal((await open(ARCHIVED)).body.data.slug, ACTIVE)
  })

  console.log('\n--- 5. Caching and outages ---')
  await check('an unchanged answer is not sent twice, a changed one is', async () => {
    add({ slug: ACTIVE })
    const etag = (await call()).headers.etag
    assert.equal((await call('', { 'if-none-match': etag })).status, 304)
    db.Problem[0].description = 'Edited'
    invalidateCurriculumCache()
    const again = await call('', { 'if-none-match': etag })
    assert.equal(again.status, 200)
  })
  await check('an outage serves the built-in questions and is not remembered', async () => {
    add({ slug: ACTIVE, title: 'New title' })
    await withDatabaseDown(async () => {
      const res = await call()
      assert.deepEqual([res.status, res.body.fallback, res.headers['cache-control']], [200, true, 'no-store'])
      assert.equal((await open(ACTIVE)).body.data.testCases.length, 10)
      assert.equal((await open('made-by-admin')).status, 503)
    })
    assert.equal((await listed(ACTIVE)).title, 'New title')
  })
  await check('an unknown or malformed address is refused', async () => {
    assert.equal((await open('does-not-exist')).status, 404)
    assert.equal((await open('a,b.eq.c')).status, 400)
  })

  console.log('\n--- 6. In the browser ---')
  await check('the list is loaded once and then reused', async () => {
    openBrowser()
    add({ slug: 'made-by-admin' })
    const [a, b] = await Promise.all([client.loadPracticeCatalog(), client.loadPracticeCatalog()])
    await client.loadPracticeCatalog()
    assert.equal(a, b)
    assert.equal(requests, 1)
    assert.equal(client.getKnownPracticeCatalog(), a)
  })
  await check('without a server, built-in questions open and others can be retried', async () => {
    openBrowser()
    serverIsUp = false
    assert.equal(await client.loadPracticeCatalog(), null)
    assert.equal(client.getKnownPracticeCatalog().belts.flatMap((b) => b.problems).length, TOTAL)
    assert.equal((await client.loadPracticeProblem(ACTIVE)).kind, 'ok')
    assert.equal((await client.loadPracticeProblem('made-by-admin')).kind, 'unavailable')
    serverIsUp = true
    add({ slug: 'made-by-admin' })
    assert.equal((await client.loadPracticeProblem('made-by-admin')).kind, 'ok')
  })
  await check('a question taken offline is reported as missing, not replaced by the built-in copy', async () => {
    openBrowser()
    add({ slug: ACTIVE, isActive: false, status: 'DRAFT' })
    assert.equal((await client.loadPracticeProblem(ACTIVE)).kind, 'missing')
  })
  await check('a page returned instead of data (static hosting) falls back to the built-in questions', async () => {
    openBrowser()
    globalThis.fetch = (async () => new Response('<!doctype html>', { status: 200 })) as any
    assert.equal(await client.loadPracticeCatalog(), null)
    assert.equal((await client.loadPracticeProblem(ACTIVE)).kind, 'ok')
  })
  await check('the next question follows the list, across empty belts, and ends after the last one', async () => {
    const catalog = getBuiltInCatalog()
    const detail = async (slug: string) => (await open(slug)).body.data
    catalog.belts[1].problems = []
    const lastOfBelt1 = catalog.belts[0].problems.at(-1)!.slug
    assert.equal(client.toWorkspaceQuestion(catalog, await detail(lastOfBelt1), 'python').nextSlug, catalog.belts[2].problems[0].slug)
    assert.equal(client.toWorkspaceQuestion(catalog, await detail(BUILT_IN.at(-1)!.slug), 'python').nextSlug, null)
  })
  await check('dashboard totals match the list', async () => {
    openBrowser()
    addAllBuiltIn()
    add({ slug: 'made-by-admin' })
    edit(ACTIVE, { isActive: false, status: 'DRAFT' })
    assert.equal(await fetchTotalProblemCount(true), TOTAL)
    const slugs = (await fetchAuthoritativeBeltsWithProblems()).flatMap((b) => b.Problem.map((p) => p.slug))
    assert.ok(slugs.includes('made-by-admin') && !slugs.includes(ACTIVE))
  })

  console.log(`\nSTUDENT PRACTICE PAGES: ${passed} PASSED, ${failed} FAILED`)
  process.exit(failed ? 1 : 0)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
