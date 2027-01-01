/**
 * Learn > Coding shows the questions managed in Content Studio. Students, the judge and Content Studio must always agree on
 * which questions exist, hidden tests must never leave the server, and nothing may disappear before the questions are
 * imported. Runs on the in-memory database, without network access.
 */
import assert from 'assert'

process.env.NODE_ENV = 'test'
process.env.ALLOW_TEST_AUTH_TOKENS = '1'

async function main() {
  const { supabaseServer } = await import('../src/server/feedbackAuth')
  const { installMockSupabaseServer } = await import('./mockDatabase')
  const { default: handler, invalidateCurriculumCache } = await import('../src/server/curriculumHandler')
  const { resolveQuestionAsync, invalidateJudgeSuiteCache, findLanguageProblem } = await import('../src/server/judge/testRepository')
  const { executeQuestion } = await import('../src/server/executeService')
  const { getAllLearnQuestions, LEARN_CODING_TOPICS } = await import('../src/data/learn/coding/index')
  const { getLearnServerSuite } = await import('../server/learn/coding/hidden/index')
  const { LEARN_TOPICS } = await import('../src/lib/learnQuestions')
  const client = await import('../src/lib/learnCatalog')
  const server = supabaseServer as any
  const db: any = installMockSupabaseServer(server)

  async function call(query = '') {
    const headers: any = {}
    let text = ''
    const res: any = { statusCode: 200, setHeader: (k: string, v: string) => (headers[k.toLowerCase()] = v), getHeader: (k: string) => headers[k.toLowerCase()], end: (t?: string) => (text = t || '') }
    await handler({ method: 'GET', url: `/api/curriculum/practice?view=${query}`, headers: {} } as any, res)
    return { status: res.statusCode, headers, text, body: text ? JSON.parse(text) : null }
  }
  const realFetch = globalThis.fetch
  let serverIsUp = true
  function openBrowser() {
    ;(globalThis as any).window = {}
    globalThis.fetch = (async (url: string) => {
      if (!serverIsUp) throw new TypeError('Failed to fetch')
      const r = await call(String(url).split('view=')[1])
      return new Response(r.text, { status: r.status })
    }) as any
  }
  const forget = () => {
    invalidateCurriculumCache()
    invalidateJudgeSuiteCache()
    client.clearLearnCatalogCache()
  }
  let passed = 0
  let failed = 0
  async function check(name: string, fn: () => Promise<void>) {
    for (const table of ['Problem', 'ProblemTestCase', 'TestCase', 'ProblemExample', 'ProblemStarterCode', 'ProblemRevision']) db[table].length = 0
    forget()
    serverIsUp = true
    openBrowser()
    try {
      await fn()
      passed++
      console.log(`  ✓ ${name}`)
    } catch (err: any) {
      failed++
      console.error(`  ✗ ${name}\n    ${err.message}`)
    } finally {
      delete (globalThis as any).window
      globalThis.fetch = realFetch
    }
  }
  async function withDatabaseDown(fn: () => Promise<void>) {
    const original = server.from
    server.from = () => {
      const answer = { data: null, error: { message: 'down' } }
      const q: any = { then: (ok: any) => ok(answer), maybeSingle: async () => answer }
      for (const m of ['select', 'eq', 'is', 'order', 'range']) q[m] = () => q
      return q
    }
    try {
      await fn()
    } finally {
      server.from = original
    }
  }

  const BUILT_IN = getAllLearnQuestions()
  const TOPIC = 'sorting'
  const TITLE = LEARN_TOPICS.find((t) => t.slug === TOPIC)!.title
  const KNOWN = BUILT_IN.find((q) => q.topicSlug === TOPIC)!
  const add = (slug: string, row: any = {}, tests: Array<[number, boolean]> = [[1, false], [2, true]]) => {
    const problem = {
      id: `id-${slug}`, slug, title: `Stored ${slug}`, description: 'From the database', inputFormat: 'in', outputFormat: 'out', explanation: 'n < 10',
      difficulty: 'Easy', order: 1, beltId: null, learningUnitId: null, subdivision: TITLE, isActive: true, status: 'PUBLISHED', approvalStatus: 'APPROVED',
      examples: [{ label: 'Example 1', input: '1', output: '2', explanation: 'why' }], starterCodes: { python: '# db', javascript: '// db' }, ...row,
    }
    db.Problem.push(problem)
    for (const [displayOrder, isHidden] of tests)
      db.ProblemTestCase.push({ id: `${slug}-${displayOrder}`, problemId: problem.id, displayOrder, isHidden, input: `${isHidden ? 'SECRET' : 'shown'}-${displayOrder}`, expectedOutput: `${isHidden ? 'SECRET' : 'shown'}-${displayOrder}` })
    return problem
  }
  const topicList = async (topic = TOPIC) => (forget(), (await client.loadLearnCatalog())![topic])
  const judge = (slug: string, topic = TOPIC) => resolveQuestionAsync(`learn:${topic}:${slug}`)

  console.log('\n--- 1. Before anything is imported ---')
  await check('the shared topic list matches the topic pages', async () => {
    assert.deepEqual(LEARN_TOPICS, LEARN_CODING_TOPICS.map((t) => ({ slug: t.slug, title: t.title })))
  })
  await check('all 480 questions are listed in the same order as before', async () => {
    const catalog = await client.loadLearnCatalog()
    for (const { slug } of LEARN_TOPICS) assert.deepEqual(catalog![slug].map((q) => q.slug), BUILT_IN.filter((q) => q.topicSlug === slug).map((q) => q.slug))
    assert.equal(Object.values(catalog!).flat().length, 480)
  })
  await check('every built-in question opens unchanged', async () => {
    for (const q of BUILT_IN) assert.deepEqual(await client.loadLearnQuestion(q.topicSlug, q.slug), { kind: 'ok', question: q })
  })
  await check('every built-in question is judged with its built-in tests', async () => {
    for (const q of BUILT_IN) {
      const r: any = await judge(q.slug, q.topicSlug)
      assert.equal(r.suite.questionId, q.id)
      assert.deepEqual(r.suite.testCases, getLearnServerSuite(q.topicSlug, q.slug)!.testCases)
    }
  })

  console.log('\n--- 2. The database decides ---')
  await check('an edited question shows its stored text, tests and languages', async () => {
    add(KNOWN.slug, { id: KNOWN.id, starterCodes: { python: '# db', java: '// db' } }, [[1, false], [2, true], [3, false]])
    const list = await topicList()
    assert.equal(list.length, 20)
    assert.equal(list.find((q) => q.slug === KNOWN.slug)!.title, `Stored ${KNOWN.slug}`)
    const { question }: any = await client.loadLearnQuestion(TOPIC, KNOWN.slug)
    assert.equal(question.problemStatement, 'From the database')
    assert.equal(question.constraints, 'n < 10')
    assert.deepEqual(question.languages, ['python', 'java'])
    assert.deepEqual(question.visibleTests.map((t: any) => t.testIndex), [1, 3])
    assert.deepEqual(question.testCaseMeta, { visibleCount: 2, hiddenCount: 1, totalCount: 3 })
    const { suite }: any = await judge(KNOWN.slug)
    assert.equal(suite.testCases.length, 3)
  })
  await check('a question an admin creates is listed, opens and runs', async () => {
    add('made-by-admin', { order: 21 })
    const list = await topicList()
    assert.equal(list.length, 21)
    assert.equal(list[20].slug, 'made-by-admin')
    assert.equal((await client.loadLearnQuestion(TOPIC, 'made-by-admin')).kind, 'ok')
    const { suite }: any = await judge('made-by-admin')
    assert.equal(suite.questionId, `learn:${TOPIC}:made-by-admin`)
  })
  for (const [label, row] of [['draft', { isActive: false, status: 'DRAFT' }], ['archived', { isActive: false, status: 'ARCHIVED', canonicalProblemId: 'x' }], ['in review', { isActive: false, status: 'PENDING_REVIEW' }]] as const) {
    await check(`a question that is ${label} is gone everywhere, and does not fall back to the built-in one`, async () => {
      add(KNOWN.slug, { id: KNOWN.id, ...row })
      add('secret-draft', row)
      const list = await topicList()
      assert.equal(list.length, 19)
      assert.equal((await client.loadLearnQuestion(TOPIC, KNOWN.slug)).kind, 'missing')
      assert.equal((await client.loadLearnQuestion(TOPIC, 'secret-draft')).kind, 'missing')
      assert.deepEqual(await judge(KNOWN.slug), { error: 'not_found' })
      assert.ok(!(await call('learn')).text.includes('secret-draft'), 'unpublished work must not be named')
    })
  }
  await check('a question moved to another topic leaves the old one', async () => {
    add(KNOWN.slug, { id: KNOWN.id, subdivision: 'Loops' })
    assert.equal((await topicList()).length, 19)
    assert.equal((await topicList('loops')).length, 21)
    assert.equal((await client.loadLearnQuestion(TOPIC, KNOWN.slug)).kind, 'missing')
    assert.deepEqual(await judge(KNOWN.slug), { error: 'not_found' })
    assert.ok('suite' in (await judge(KNOWN.slug, 'loops')))
    assert.deepEqual(await judge(KNOWN.slug), { error: 'not_found' }, 'also when the answer is cached')
  })
  await check('a stored question without tests keeps the built-in tests, on the page and in the judge', async () => {
    add(KNOWN.slug, { id: KNOWN.id }, [])
    const { question }: any = await client.loadLearnQuestion(TOPIC, KNOWN.slug)
    assert.equal(question.title, `Stored ${KNOWN.slug}`)
    assert.deepEqual(question.visibleTests, KNOWN.visibleTests)
    assert.equal(((await judge(KNOWN.slug)) as any).suite.testCases.length, KNOWN.testCaseMeta.totalCount)
  })

  console.log('\n--- 3. Practice and Learn stay apart ---')
  await check('Practice and lesson questions never appear in Learn, even in a topic with the same name', async () => {
    add('practice-one', { beltId: 'belt-1' })
    add('lesson-one', { learningUnitId: 'unit-1' })
    add('no-topic', { subdivision: 'General' })
    assert.equal((await topicList()).length, 20)
    for (const slug of ['practice-one', 'lesson-one', 'no-topic']) {
      assert.equal((await client.loadLearnQuestion(TOPIC, slug)).kind, 'missing', slug)
      assert.deepEqual(await judge(slug), { error: 'not_found' }, slug)
    }
  })
  await check('Learn questions never appear in Practice, and are judged as Learn even by their bare slug', async () => {
    add('made-by-admin')
    assert.ok(!(await call('student')).text.includes('made-by-admin'))
    assert.equal((await call('student&slug=made-by-admin')).status, 404)
    const { suite }: any = await resolveQuestionAsync('made-by-admin')
    assert.equal(suite.source, 'learn')
    assert.equal(suite.questionId, `learn:${TOPIC}:made-by-admin`)
  })

  console.log('\n--- 4. Languages ---')
  await check('run and submit accept exactly the stored languages', async () => {
    add(KNOWN.slug, { id: KNOWN.id, starterCodes: { python: '#', cpp: '//' } })
    assert.equal(await findLanguageProblem(KNOWN.id, 'cpp'), null)
    assert.match((await findLanguageProblem(KNOWN.id, 'nodejs'))!, /JavaScript isn't available/)
    const refused = await executeQuestion({ questionSlug: KNOWN.id, language: 'nodejs', code: 'x', isSubmit: false } as any)
    assert.equal(refused.error, 'Unsupported Language')
  })
  await check('the Python-only note goes away when an admin adds a language', async () => {
    const pythonOnly = BUILT_IN.find((q) => q.isPythonOnly)!
    const title = pythonOnly.topicTitle
    add(pythonOnly.slug, { id: pythonOnly.id, subdivision: title, starterCodes: { python: '#' } })
    assert.equal(((await client.loadLearnQuestion(pythonOnly.topicSlug, pythonOnly.slug)) as any).question.isPythonOnly, true)
    db.Problem[0].starterCodes = { python: '#', java: '//' }
    forget()
    assert.equal(((await client.loadLearnQuestion(pythonOnly.topicSlug, pythonOnly.slug)) as any).question.isPythonOnly, undefined)
    assert.equal(await findLanguageProblem(pythonOnly.id, 'java'), null)
  })

  console.log('\n--- 5. Safety ---')
  await check('hidden tests never leave the server', async () => {
    add('made-by-admin')
    const replies = [await call('learn'), await call(`learn&topic=${TOPIC}&slug=made-by-admin`)]
    for (const r of replies) assert.ok(r.status === 200 && !r.text.includes('SECRET'))
    assert.ok(replies[1].text.includes('shown-1'))
  })
  await check('an outage shows the built-in questions, is not cached, and is not judged against outdated tests', async () => {
    await withDatabaseDown(async () => {
      assert.equal((await call('learn')).status, 503)
      assert.equal((await call('learn')).headers['cache-control'], 'no-store')
      assert.equal(await client.loadLearnCatalog(), null)
      assert.equal(client.getKnownLearnCatalog()[TOPIC].length, 20)
      assert.equal((await client.loadLearnQuestion(TOPIC, KNOWN.slug)).kind, 'ok')
      assert.equal((await client.loadLearnQuestion(TOPIC, 'made-by-admin')).kind, 'unavailable')
      assert.deepEqual(await judge(KNOWN.slug), { error: 'db_unavailable' })
    })
    add(KNOWN.slug, { id: KNOWN.id })
    assert.equal(((await client.loadLearnQuestion(TOPIC, KNOWN.slug)) as any).question.title, `Stored ${KNOWN.slug}`)
  })
  await check('an unreachable server still leaves the built-in questions', async () => {
    serverIsUp = false
    assert.equal(client.getKnownLearnCatalog()[TOPIC].length, 20)
    assert.equal((await client.loadLearnQuestion(TOPIC, KNOWN.slug)).kind, 'ok')
  })
  await check('unknown topics and malformed names are refused', async () => {
    assert.equal((await call('learn&topic=nope&slug=x')).status, 404)
    assert.equal((await call('learn&topic=sorting&slug=a:b')).status, 400)
    assert.equal((await client.loadLearnQuestion('nope', 'x')).kind, 'missing')
  })
  await check('more than 1000 stored questions are all read', async () => {
    for (let i = 0; i < 1100; i++) add(`bulk-${i}`, { order: 100 + i }, [])
    assert.equal((await topicList()).length, 1120)
  })

  console.log('\n--- 6. Content Studio ---')
  const { default: superAdmin, resetSuperAdminRateLimitsForTesting, SUPER_ADMIN_EMAIL } = await import('../src/server/superAdminHandler')
  const { default: contentManager, resetContentManagerRateLimitsForTesting } = await import('../src/server/contentManagerHandler')
  const as = (handler: any, token: string) => async (action: string, body: any = {}) => {
    resetSuperAdminRateLimitsForTesting()
    resetContentManagerRateLimitsForTesting()
    let out: any
    const res: any = { statusCode: 200, setHeader() {}, getHeader() {}, end() {}, status: (code: number) => ({ json: (data: any) => (out = { status: code, ...data }) }), json() {} }
    await handler({ method: 'POST', url: '/api/super-admin/questions', headers: { authorization: `Bearer ${token}` }, body: { action, ...body }, socket: { remoteAddress: '127.0.0.1' } } as any, res)
    return out
  }
  const MANAGER_TOKEN = 'test_auth_CONTENT_MANAGER_author1@kalvilearn.test'
  db.users.push({ id: 'cm-1', email: 'author1@kalvilearn.test', name: 'Author', role: 'STUDENT', status: 'ACTIVE' })
  const admin = as(superAdmin, `test_auth_SUPERADMIN_${SUPER_ADMIN_EMAIL}`)
  const manager = as(contentManager, MANAGER_TOKEN)
  assert.equal((await admin('grant_content_manager', { userId: 'cm-1' })).status, 200)
  const topics = async () => (await admin('list_learn_topics')).data.topics
  const newQuestion = {
    title: 'Made Here', slug: 'made-here', difficulty: 'Easy', subdivision: TITLE, description: 'Text', status: 'PUBLISHED', questionType: 'LEARN_TOPIC',
    examples: [{ input: '1', output: '1' }], starterCodes: { python: '# hi' }, testCases: [{ input: ' 1 ', expectedOutput: '1', isHidden: false }, { input: '', expectedOutput: '0', isHidden: true }],
  }
  await check('importing copies all 480 questions exactly; students notice nothing', async () => {
    const before = await client.loadLearnCatalog()
    assert.ok((await topics()).every((t: any) => t.total === 0 && t.notImported === 20))
    for (const { slug } of LEARN_TOPICS) {
      const r = await admin('import_learn_topic', { topic: slug })
      assert.equal(r.success, true, r.message)
      assert.equal(r.data.imported, 20)
    }
    assert.equal(db.Problem.length, 480)
    assert.ok((await topics()).every((t: any) => t.published === 20 && t.total === 20 && t.notImported === 0))
    forget()
    const strip = (q: any) => ['id', 'slug', 'topicSlug', 'title', 'order', 'difficulty', 'problemStatement', 'languages'].map((k) => JSON.stringify(k === 'languages' ? [...q[k]].sort() : q[k])).join()
    const after = await client.loadLearnCatalog()
    for (const { slug } of LEARN_TOPICS) assert.deepEqual(after![slug].map(strip), before![slug].map(strip))
    for (const q of BUILT_IN) {
      const { question }: any = await client.loadLearnQuestion(q.topicSlug, q.slug)
      for (const key of ['title', 'problemStatement', 'inputFormat', 'outputFormat', 'constraints', 'examples', 'visibleTests', 'testCaseMeta', 'pythonOnlyNote'] as const)
        assert.deepEqual(question[key], q[key], `${q.id} ${key}`)
      assert.equal(Boolean(question.isPythonOnly), Boolean(q.isPythonOnly), q.id)
      for (const language of q.languages!) assert.equal(question.starterCodes[language], q.starterCodes![language], `${q.id} ${language}`)
      const { suite }: any = await judge(q.slug, q.topicSlug)
      assert.equal(suite.fromDatabase, true)
      assert.equal(suite.questionId, q.id)
      assert.deepEqual(suite.testCases, getLearnServerSuite(q.topicSlug, q.slug)!.testCases, q.id)
      assert.deepEqual([...suite.languages].sort(), [...q.languages!].sort())
    }
  })
  await check('importing again changes nothing, and never overwrites an edit', async () => {
    add(KNOWN.slug, { id: KNOWN.id, title: 'Edited' })
    assert.deepEqual((({ imported, alreadyStored }) => ({ imported, alreadyStored }))((await admin('import_learn_topic', { topic: TOPIC })).data), { imported: 19, alreadyStored: 1 })
    assert.equal((await admin('import_learn_topic', { topic: TOPIC })).data.imported, 0)
    assert.equal(db.Problem.find((p: any) => p.id === KNOWN.id).title, 'Edited')
    assert.equal((await admin('import_learn_topic', { topic: 'nope' })).status, 404)
  })
  await check('an import that stops half way says so and can be run again', async () => {
    const rpc = server.rpc
    let calls = 0
    server.rpc = async (...args: any[]) => (++calls > 5 ? { data: null, error: { message: 'timeout' } } : rpc.apply(server, args))
    const first = await admin('import_learn_topic', { topic: TOPIC })
    server.rpc = rpc
    assert.equal(first.success, false)
    assert.equal(first.data.imported, 5)
    assert.equal((await topicList()).length, 20)
    assert.equal((await admin('import_learn_topic', { topic: TOPIC })).data.imported, 15)
  })
  await check('an admin creates, edits, moves and unpublishes a question, and students follow', async () => {
    const made = await admin('create_question', newQuestion)
    assert.equal(made.status, 201, made.message)
    assert.equal(made.data.beltId, null)
    assert.equal(made.data.order, 21)
    assert.equal((await topicList())[20].slug, 'made-here')
    assert.deepEqual(((await judge('made-here')) as any).suite.testCases.map((t: any) => t.input), [' 1 ', ''])
    const id = made.data.id
    assert.equal((await admin('update_question', { id, title: 'Renamed', subdivision: 'Loops' })).status, 200)
    assert.equal((await topicList('loops'))[20].title, 'Renamed')
    assert.equal((await topicList()).length, 20)
    assert.equal((await admin('toggle_question_status', { id, isActive: false })).status, 200)
    assert.equal((await topicList('loops')).length, 20)
    assert.deepEqual(await judge('made-here', 'loops'), { error: 'not_found' })
  })
  await check('wrong places and taken names are refused', async () => {
    assert.equal((await admin('create_question', { ...newQuestion, subdivision: 'General' })).status, 400)
    assert.equal((await admin('create_question', { ...newQuestion, questionType: undefined })).status, 400, 'Practice still needs a belt')
    assert.equal((await admin('create_question', { ...newQuestion, slug: KNOWN.slug })).status, 409, 'a built-in name is taken before the import too')
    const { id } = (await admin('create_question', newQuestion)).data
    assert.equal((await admin('update_question', { id, subdivision: 'General' })).status, 400)
    assert.equal((await admin('update_question', { id, beltId: 'mock-belt-1' })).status, 400)
    assert.equal((await admin('update_question', { id, beltId: null, title: 'Fine' })).status, 200)
  })
  await check('deleting an original question archives it; deleting an added one removes it', async () => {
    add(KNOWN.slug, { id: KNOWN.id })
    const { id } = (await admin('create_question', newQuestion)).data
    const original = await admin('delete_question', { id: KNOWN.id })
    assert.match(original.message, /archived instead of deleted/)
    assert.equal((await topicList()).length, 20)
    assert.equal((await admin('delete_question', { id })).data.archived, undefined)
    assert.equal(db.Problem.length, 1)
    assert.equal((await topicList()).length, 19)
    assert.equal((await client.loadLearnQuestion(TOPIC, KNOWN.slug)).kind, 'missing')
  })
  await check('lists keep Learn, Practice and lessons apart, with totals for the topic', async () => {
    add('learn-one')
    add('learn-two', { subdivision: 'Loops' })
    add('practice-one', { beltId: 'mock-belt-1' })
    const list = async (query: any) => (await admin('list_questions', query)).data
    const learn = await list({ questionType: 'LEARN_TOPIC', topic: TITLE })
    assert.deepEqual(learn.questions.map((q: any) => [q.slug, q.beltId]), [['learn-one', null]])
    assert.equal(learn.stats.total, 1)
    assert.deepEqual((await list({ questionType: 'PRACTICE', topic: TITLE })).questions.map((q: any) => q.slug), ['practice-one'])
    assert.equal((await list({})).total, 3)
    add('practice-two', { beltId: 'mock-belt-2' })
    add('lesson-one', { learningUnitId: 'unit-1' })
    const beltOne = await list({ questionType: 'PRACTICE', belt: '1' })
    assert.deepEqual(beltOne.questions.map((q: any) => q.slug), ['practice-one'])
    assert.equal(beltOne.stats.total, 1, 'the totals of a belt page count that belt only')
    assert.equal((await list({ questionType: 'PRACTICE' })).stats.total, 2)
  })
  await check('Content Managers cannot see or change Learn questions', async () => {
    const { id } = add('learn-one')
    add('practice-one', { beltId: 'mock-belt-1' })
    const list = await manager('list_questions')
    assert.equal(list.status, 200, list.message)
    assert.deepEqual(list.data.questions.map((q: any) => q.slug), ['practice-one'])
    for (const action of ['get_question', 'update_question', 'delete_question', 'duplicate_question', 'toggle_question_status'])
      assert.equal((await manager(action, { id, title: 'Changed', isActive: false })).status, 403, action)
    assert.equal(db.Problem[0].title, 'Stored learn-one')
    for (const action of ['list_learn_topics', 'import_learn_topic']) assert.notEqual((await manager(action, { topic: TOPIC })).status, 200, action)
    assert.equal((await as(superAdmin, MANAGER_TOKEN)('import_learn_topic', { topic: TOPIC })).status, 403)
  })

  console.log(`\n${passed} passed, ${failed} failed`)
  process.exit(failed ? 1 : 0)
}
main()
