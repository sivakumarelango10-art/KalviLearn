/**
 * Admin changes to Practice must reach students. The student pages (GET /api/practice + src/data/practiceBank) and the
 * judge (Run / Submit) must both use them, and must both keep the shipped problems wherever nobody made a change.
 *
 * Run: npm run test:practice-admin-edits
 */
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'

process.env.ALLOW_TEST_AUTH_TOKENS = '1'
delete process.env.PRACTICE_ARCHIVE_ENABLED
delete process.env.VITE_PRACTICE_ARCHIVE_ENABLED

const { default: problemsData } = await import('../src/data/problems.json')
const { supabaseServer } = await import('../src/server/feedbackAuth')
const { installMockSupabaseServer } = await import('./mockDatabase')
const { default: superAdminHandler, resetSuperAdminRateLimitsForTesting } = await import('../src/server/superAdminHandler')
const { default: contentManagerHandler, resetContentManagerRateLimitsForTesting } = await import(
  '../src/server/contentManagerHandler'
)
const { default: practiceHandler } = await import('../src/server/practiceHandler')
const { default: submitHandler } = await import('../src/server/submitHandler')
const { resetPracticeContentCache } = await import('../src/server/practiceContent')
const { getServerTests, resolveQuestionAsync } = await import('../src/server/judge/testRepository')
const { getPracticeBank, setPracticeEdits } = await import('../src/data/practiceBank')
const { CURRICULA, getProblemByLanguageAndSlug } = await import('../src/data/curriculum/index')
const { getActiveProblemsCount } = await import('../src/lib/problemStatsService')

const ADMIN = 'Bearer test_auth_superadmin_sgjitbros@gmail.com'
const MANAGER = 'Bearer test_auth_content_manager_synthetic.content@kalvilearn.test'
const STUDENT = 'Bearer test_auth_student_synthetic.student@kalvilearn.test'

const db = installMockSupabaseServer(supabaseServer)
const shippedBelts = problemsData as any[]
const shipped = (slug: string) => shippedBelts.flatMap((b) => b.problems).find((p: any) => p.slug === slug)

// The database copy of the shipped problems, as seeded: no updatedBy, some archived by a migration, text out of date.
db.Problem.length = 0
db.TestCase.length = 0
for (const belt of shippedBelts) {
  for (const p of belt.problems) {
    db.Problem.push({
      id: `db-${p.slug}`,
      beltId: `mock-belt-${belt.order}`,
      learningUnitId: null,
      order: p.order,
      slug: p.slug,
      title: `${p.title} (old copy)`,
      difficulty: p.difficulty,
      subdivision: p.subdivision,
      description: 'Old copy',
      inputFormat: p.inputFormat,
      outputFormat: p.outputFormat,
      explanation: p.explanation,
      examples: p.examples,
      starterCodes: p.starterCodes,
      isActive: p.isActive,
      status: p.isActive ? 'PUBLISHED' : 'ARCHIVED',
      approvalStatus: 'APPROVED',
      updatedAt: '2026-09-01T00:00:00.000Z',
    })
    db.TestCase.push({ id: `old-${p.slug}`, problemId: `db-${p.slug}`, testIndex: 1, input: 'old', expectedOutput: 'old', isHidden: false })
  }
}
const managerId = '00000000-0000-0000-0000-000000000099'
db.users.push({ id: managerId, email: 'synthetic.content@kalvilearn.test', role: 'CONTENT_MANAGER', status: 'ACTIVE' })
db.content_managers.push({ id: 'cm-1', user_id: managerId, email: 'synthetic.content@kalvilearn.test', name: 'Synthetic' })
db.content_manager_assignments.push({ id: 'as-1', user_id: managerId, status: 'ACTIVE', is_active: true, scope_type: 'GLOBAL' })

async function call(handler: any, options: { token?: string; method?: string; url?: string; body?: any }) {
  resetSuperAdminRateLimitsForTesting()
  resetContentManagerRateLimitsForTesting()
  const req: any = Object.assign(new EventEmitter(), {
    method: options.method || 'POST',
    url: options.url || '/api/x',
    headers: { 'content-type': 'application/json', authorization: options.token },
    body: options.body || {},
    query: {},
    socket: { remoteAddress: '127.0.0.1' },
  })
  let text = ''
  const headers: Record<string, string> = {}
  const res: any = {
    statusCode: 200,
    setHeader: (k: string, v: string) => (headers[k.toLowerCase()] = v),
    getHeader: (k: string) => headers[k.toLowerCase()],
    write: (c: any) => (text += c),
    end: (c: any) => (text += c ?? ''),
    flushHeaders() {},
  }
  await handler(req, res)
  return { status: res.statusCode as number, body: text ? JSON.parse(text) : null, text }
}

async function admin(action: string, body: Record<string, unknown> = {}, expected = 200) {
  const res = await call(superAdminHandler, { token: ADMIN, url: '/api/super-admin/questions', body: { action, ...body } })
  assert.equal(res.status, expected, `${action}: ${res.text.slice(0, 300)}`)
  return res.body.data ?? res.body
}
async function manager(action: string, body: Record<string, unknown> = {}, expected = 200) {
  const res = await call(contentManagerHandler, { token: MANAGER, url: '/api/content-manager/questions', body: { action, ...body } })
  assert.equal(res.status, expected, `${action}: ${res.text.slice(0, 300)}`)
  return res.body.data ?? res.body
}

/** What a student's browser does when it opens Practice, without waiting for the caches to run out. */
async function openPractice() {
  resetPracticeContentCache()
  const res = await call(practiceHandler, { method: 'GET', url: '/api/practice' })
  assert.equal(res.status, 200, res.text.slice(0, 300))
  setPracticeEdits(res.body.data)
  return res
}
const studentProblem = (slug: string) => getProblemByLanguageAndSlug('python', slug)
const judgeTests = async (slug: string) => {
  resetPracticeContentCache()
  const resolved = await resolveQuestionAsync(slug)
  return 'suite' in resolved ? resolved.suite : null
}

const NEW_QUESTION = {
  title: 'Double It',
  slug: 'admin-double-it',
  difficulty: 'Easy',
  topic: 'Warm up',
  description: 'Print twice the number.',
  inputFormat: 'One integer.',
  outputFormat: 'One integer.',
  constraints: '1 <= n <= 100',
  beltId: 'mock-belt-2',
  examples: [{ input: '2', output: '4', explanation: 'Twice 2 is 4.' }],
  starterCodes: { python: 'n = int(input())', javascript: '', java: '', cpp: '' },
  // Hidden before visible: students and the judge must still agree on the numbering.
  testCases: [
    { input: '777001', expectedOutput: '1554002', isHidden: true },
    { input: '2', expectedOutput: '4', isHidden: false },
    { input: '5', expectedOutput: '10', isHidden: false },
  ],
}

let failed = 0
async function test(name: string, run: () => Promise<void> | void) {
  try {
    await run()
    console.log(`  ✓ ${name}`)
  } catch (err: any) {
    failed++
    console.error(`  ✗ ${name}\n    ${err?.stack || err}`)
  }
}

const EDITED = 'belt-1-q1-arithmetic-check-v1'
const MIGRATION_ARCHIVED = shippedBelts.flatMap((b) => b.problems).find((p: any) => p.isActive === false).slug as string

console.log('Admin changes to Practice')

await test('Nothing edited: students and judge use the shipped problems, whatever the database copy says', async () => {
  const { body } = await openPractice()
  assert.deepEqual(body.data, { questions: [], hiddenSlugs: [], belts: [] })
  assert.deepEqual(getPracticeBank(), shippedBelts)
  assert.equal(getActiveProblemsCount(), 500)
  assert.deepEqual((await judgeTests(EDITED))?.testCases, getServerTests(`practice:${EDITED}`)?.testCases)
  assert.equal((await judgeTests(MIGRATION_ARCHIVED))?.testCases.length, 10)
})

await test('Admins see untouched problems as students do: published, with the shipped text and tests', async () => {
  const list = await admin('list_questions', { status: 'ARCHIVED', limit: 100 })
  assert.equal(list.questions.length, 0)
  const { belts } = await admin('list_belts')
  assert.equal(belts[0].publishedCount, shippedBelts[0].problems.length)
  for (const get of [admin, manager]) {
    const detail = await get('get_question', { id: `db-${MIGRATION_ARCHIVED}` })
    assert.equal(detail.status, 'PUBLISHED')
    assert.equal(detail.title, shipped(MIGRATION_ARCHIVED).title)
    assert.equal(detail.description, shipped(MIGRATION_ARCHIVED).description)
    assert.equal(detail.constraints, shipped(MIGRATION_ARCHIVED).constraints)
    assert.equal(detail.testCases.length, 10)
  }
})

await test('Editing only the title changes the title and keeps everything else as shipped', async () => {
  await admin('update_question', { id: `db-${EDITED}`, title: 'Fresh Title' })
  await openPractice()
  for (const curriculum of Object.values(CURRICULA)) {
    assert.equal(curriculum.belts[0].problems[0].title, 'Fresh Title')
  }
  const problem = studentProblem(EDITED)!
  assert.equal(problem.description, shipped(EDITED).description)
  assert.equal(problem.constraints, shipped(EDITED).constraints)
  assert.deepEqual(problem.testCases, shipped(EDITED).testCases)
  assert.deepEqual((await judgeTests(EDITED))?.testCases, getServerTests(`practice:${EDITED}`)?.testCases)
  assert.equal(getActiveProblemsCount(), 500)
})

await test('Edited test cases reach the judge, and the original can be restored', async () => {
  await admin('update_question', { id: `db-${EDITED}`, testCases: NEW_QUESTION.testCases })
  await openPractice()
  assert.equal(studentProblem(EDITED)?.testCases.length, 3)
  assert.equal((await judgeTests(EDITED))?.testCases.length, 3)

  await admin('restore_question_revision', { problemId: `db-${EDITED}`, revisionId: '1' })
  await openPractice()
  assert.equal(studentProblem(EDITED)?.title, shipped(EDITED).title)
  assert.deepEqual((await judgeTests(EDITED))?.testCases, getServerTests(`practice:${EDITED}`)?.testCases)
})

let newId = ''
await test('A new draft stays hidden; once published it is last in its belt and can be opened in every language', async () => {
  newId = (await admin('create_question', { ...NEW_QUESTION, status: 'DRAFT', isActive: false }, 201)).id
  await openPractice()
  assert.equal(studentProblem(NEW_QUESTION.slug), null)
  assert.equal(await judgeTests(NEW_QUESTION.slug), null)

  await admin('toggle_question_status', { id: newId, isActive: true })
  await openPractice()
  assert.equal(getActiveProblemsCount(), 501)
  for (const curriculum of Object.values(CURRICULA)) {
    assert.equal(curriculum.belts[1].problems.at(-1)?.slug, NEW_QUESTION.slug)
  }
  assert.equal(studentProblem(NEW_QUESTION.slug)?.constraints, NEW_QUESTION.constraints)
})

await test('Hidden test data never reaches the browser, and numbering matches the judge', async () => {
  const { text } = await openPractice()
  assert(!text.includes('777001') && !text.includes('1554002'))
  assert.deepEqual(studentProblem(NEW_QUESTION.slug)?.testCases, [
    { testIndex: 1, isHidden: false, input: '2', expectedOutput: '4' },
    { testIndex: 2, isHidden: false, input: '5', expectedOutput: '10' },
    { testIndex: 3, isHidden: true },
  ])
  const suite = await judgeTests(NEW_QUESTION.slug)
  assert.deepEqual(suite?.testCases.map((t) => [t.testIndex, t.input, t.isHidden]), [[1, '2', false], [2, '5', false], [3, '777001', true]])
})

await test('A student can solve the new question and the submission is saved', async () => {
  const res = await call(submitHandler, {
    token: STUDENT,
    body: { questionSlug: NEW_QUESTION.slug, language: 'python', code: 'print(int(input()) * 2)' },
  })
  assert.equal(res.status, 200, res.text.slice(0, 300))
  assert.equal(res.body.status, 'ACCEPTED', res.text.slice(0, 300))
  assert.equal(res.body.total, 3)
  assert.equal(res.body.questionId, `practice:${NEW_QUESTION.slug}`)
  assert(!res.text.includes('777001'))
  // Synthetic students are never written to the database; what matters is that the question was recognised.
  assert.notEqual(res.body.persistence?.reason, 'question_not_registered')
})

await test('Slugs of shipped Practice and Learn questions cannot be taken', async () => {
  const { CODING_TOPICS } = await import('../src/coding/topics')
  assert(CODING_TOPICS.length > 0)
  const { listAllQuestionIds } = await import('../src/server/judge/testRepository')
  const learnSlug = listAllQuestionIds().find((id) => id.startsWith('coding:'))!.slice('coding:'.length)
  await admin('create_question', { ...NEW_QUESTION, slug: learnSlug }, 409)
  await manager('create_question', { ...NEW_QUESTION, slug: learnSlug }, 409)
})

await test('Archiving a built-in problem hides it from students and the judge; publishing brings it back as shipped', async () => {
  const slug = shippedBelts[2].problems[0].slug
  await admin('toggle_question_status', { id: `db-${slug}`, status: 'ARCHIVED', isActive: false })
  await openPractice()
  assert.equal(studentProblem(slug), null)
  assert.equal(await judgeTests(slug), null)
  assert.equal(getActiveProblemsCount(), 500)

  await admin('toggle_question_status', { id: `db-${slug}`, isActive: true })
  await openPractice()
  assert.equal(studentProblem(slug)?.title, shipped(slug).title)
  assert.deepEqual(studentProblem(slug)?.testCases, shipped(slug).testCases)
  assert.equal((await judgeTests(slug))?.testCases.length, 10)
})

await test('Status changes from before this feature do not bring back an outdated database copy', async () => {
  const slug = shippedBelts[3].problems[0].slug
  Object.assign(db.Problem.find((p: any) => p.slug === slug), { updatedBy: 'someone', status: 'PUBLISHED', isActive: true })
  await openPractice()
  assert.equal(studentProblem(slug)?.title, shipped(slug).title)
  assert.equal((await judgeTests(slug))?.testCases.length, 10)
})

await test('Built-in problems cannot be deleted, new ones can', async () => {
  const slug = shippedBelts[4].problems[0].slug
  await admin('delete_question', { id: `db-${slug}` }, 409)
  await manager('delete_question', { id: `db-${slug}` }, 409)
  assert(db.Problem.some((p: any) => p.slug === slug))

  const copy = await admin('duplicate_question', { id: newId }, 201)
  await admin('delete_question', { id: copy.id })
  assert(!db.Problem.some((p: any) => p.id === copy.id))
})

await test('An edit sent for review reaches students only after approval', async () => {
  for (const [id, slug, before] of [
    [newId, NEW_QUESTION.slug, NEW_QUESTION.title],
    [`db-${shippedBelts[5].problems[0].slug}`, shippedBelts[5].problems[0].slug, shippedBelts[5].problems[0].title],
  ]) {
    const testsBefore = (await judgeTests(slug))?.testCases
    await manager('update_question', { id, title: 'Waiting', testCases: [{ input: '1', expectedOutput: '1' }], status: 'PENDING_REVIEW', submitForReview: true })
    await openPractice()
    assert.equal(studentProblem(slug)?.title, before)
    assert.deepEqual((await judgeTests(slug))?.testCases, testsBefore)

    // A second save while waiting must not leak either.
    await manager('update_question', { id, title: 'Waiting again' })
    await openPractice()
    assert.equal(studentProblem(slug)?.title, before)

    const review = await call(superAdminHandler, {
      token: ADMIN,
      url: '/api/super-admin/content-managers',
      body: { action: 'approve_publish_content', id, resourceType: 'PROBLEM' },
    })
    assert.equal(review.status, 200, review.text.slice(0, 300))
    await openPractice()
    assert.equal(studentProblem(slug)?.title, 'Waiting again')
    assert.equal((await judgeTests(slug))?.testCases.length, 1)
  }
})

await test('Belt edits show; belts nobody edited keep the shipped text', async () => {
  db.Belt[4].description = 'Old copy'
  await admin('update_belt', { id: 'mock-belt-4', title: 'Violet Belt', color: '#7C3AED', description: 'New text' })
  await openPractice()
  const [belt4, belt5] = CURRICULA.java.belts.slice(3, 5)
  assert.equal(belt4.title, 'Violet Belt')
  assert.equal(belt4.color, '#7C3AED')
  assert.equal(belt4.description, 'New text')
  assert.equal(belt5.description, shippedBelts[4].description)
})

await test('Moving a problem to another belt moves it for students', async () => {
  const slug = shippedBelts[6].problems[0].slug
  await admin('update_question', { id: `db-${slug}`, beltId: 'mock-belt-8' })
  await openPractice()
  assert.equal(studentProblem(slug)?.belt, 8)
  assert.equal(getPracticeBank().flatMap((b) => b.problems).filter((p) => p.slug === slug).length, 1)
})

await test('Database down: practice keeps working on shipped problems, then recovers', async () => {
  const from = supabaseServer.from
  resetPracticeContentCache()
  let queries = 0
  supabaseServer.from = (() => {
    queries++
    throw new Error('connection refused')
  }) as any
  const warn = [console.warn, console.error]
  console.warn = console.error = () => {}
  try {
    assert.equal((await call(practiceHandler, { method: 'GET' })).status, 503)
    assert.equal((await judgeTests('belt-1-q2-absolute-difference-v1'))?.testCases.length, 10)
    // The next questions do not wait for the broken database again.
    queries = 0
    const next = await resolveQuestionAsync('belt-1-q3-largest-of-three-v1')
    assert('suite' in next && next.suite.testCases.length === 10)
    assert.equal(queries, 0)
  } finally {
    supabaseServer.from = from
    ;[console.warn, console.error] = warn
  }
  await openPractice()
})

await test('The endpoint is read-only', async () => {
  assert.equal((await call(practiceHandler, { method: 'POST' })).status, 405)
})

console.log(failed ? `\n${failed} FAILED` : '\nAll passed')
process.exit(failed ? 1 : 0)
