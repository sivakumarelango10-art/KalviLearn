/**
 * Super admin and content manager actions must not overwrite roles, leave replaced managers with access, lose a
 * question's tests, or report a failed deletion as successful. Runs on the in-memory database, without network access.
 */
import assert from 'assert'
import { EventEmitter } from 'events'
process.env.ALLOW_TEST_AUTH_TOKENS = '1'

async function main() {
  const { default: superAdminHandler, resetSuperAdminRateLimitsForTesting } = await import('../src/server/superAdminHandler')
  const { default: contentHandler, resetContentManagerRateLimitsForTesting } = await import('../src/server/contentManagerHandler')
  const { default: campusHandler, resetCampusRateLimitsForTesting } = await import('../src/server/campusHandler')
  const { supabaseServer } = await import('../src/server/feedbackAuth')
  const { installMockSupabaseServer } = await import('./mockDatabase')
  const { resolveQuestionAsync } = await import('../src/server/judge/testRepository')
  const server = supabaseServer as any
  const db: any = installMockSupabaseServer(server)

  async function call(handler: any, url: string, token: string, body: unknown) {
    resetSuperAdminRateLimitsForTesting()
    resetContentManagerRateLimitsForTesting()
    resetCampusRateLimitsForTesting()
    const req: any = new EventEmitter()
    Object.assign(req, { method: 'POST', url, body, query: {}, socket: { remoteAddress: '127.0.0.1' } })
    req.headers = { 'content-type': 'application/json', authorization: `Bearer ${token}` }
    let payload: any
    const res: any = {
      statusCode: 200,
      setHeader() {},
      getHeader() {},
      status(code: number) {
        this.statusCode = code
        return this
      },
      json(data: unknown) {
        payload = data
      },
      end(chunk?: string) {
        if (chunk) payload = JSON.parse(chunk)
      },
    }
    await handler(req, res)
    return { status: res.statusCode as number, body: payload }
  }
  const admin = (body: any) => call(superAdminHandler, '/api/super-admin', 'test_auth_superadmin_sgjitbros@gmail.com', body)
  const content = (body: any) =>
    call(contentHandler, '/api/content-manager/questions', 'test_auth_content_manager_synthetic.content@kalvilearn.test', body)
  const campus = (body: any) =>
    call(campusHandler, '/api/campus', 'test_auth_campus_manager_synthetic.campus@kalvilearn.test', body)

  const user = (email: string) => db.users.find((u: any) => u.email === email)
  const tests = (id: string) => [
    db.ProblemTestCase.filter((t: any) => t.problemId === id).length,
    db.TestCase.filter((t: any) => t.problemId === id).length,
  ]
  let passed = 0
  let failed = 0
  async function check(name: string, fn: () => Promise<void>) {
    try {
      await fn()
      passed++
      console.log(`  ✓ ${name}`)
    } catch (err: any) {
      failed++
      console.error(`  ✗ ${name}\n    ${err.message}`)
    }
  }

  const SUPER = 'sgjitbros@gmail.com'
  const CONTENT = 'synthetic.content@kalvilearn.test'
  const OLD_MANAGER = user('synthetic.campus@kalvilearn.test').id
  const home = db.campuses[0]
  home.manager_id = OLD_MANAGER

  console.log('\n--- 1. Roles ---')
  for (const action of ['enroll_student', 'provision_mentor', 'provision_manager']) {
    await check(`${action} refuses an account with another role`, async () => {
      const before = { ...user(CONTENT) }
      assert.equal((await admin({ action, name: 'X', email: CONTENT, campusId: home.id })).status, 409)
      assert.deepEqual(user(CONTENT), before)
    })
    await check(`${action} refuses the super admin account`, async () => {
      const before = { ...user(SUPER) }
      assert.equal((await admin({ action, name: 'X', email: SUPER, campusId: home.id })).status, 403)
      assert.deepEqual(user(SUPER), before)
    })
  }
  await check('people can still be added, and added again to refresh their details', async () => {
    for (const [action, role] of [['enroll_student', 'STUDENT'], ['provision_mentor', 'MENTOR'], ['provision_manager', 'CAMPUS_MANAGER']]) {
      const email = `${role.toLowerCase()}@new.test`
      assert.equal((await admin({ action, name: 'First', email })).status, 201)
      assert.equal((await admin({ action, name: 'Second', email })).status, 201)
      assert.equal(user(email).role, role)
      assert.equal(user(email).name, 'Second')
    }
  })
  await check('manager actions refuse the super admin account', async () => {
    for (const action of ['toggle_manager_status', 'assign_manager_campus', 'update_manager']) {
      const extra = { status: 'INACTIVE', campusId: home.id, name: 'X' }
      assert.equal((await admin({ action, managerId: user(SUPER).id, ...extra })).status, 403)
    }
    assert.equal(user(SUPER).status, 'ACTIVE')
  })

  console.log('\n--- 2. Replaced managers ---')
  const NEW_MANAGER = user('campus_manager@new.test').id
  const replace: Array<[string, () => Promise<{ status: number }>]> = [
    ['assign_manager_campus', () => admin({ action: 'assign_manager_campus', managerId: NEW_MANAGER, campusId: home.id })],
    ['update_manager', () => admin({ action: 'update_manager', managerId: NEW_MANAGER, campusId: home.id })],
    ['update_campus', () => admin({ action: 'update_campus', campusId: home.id, managerId: NEW_MANAGER })],
    ['assign_campus_manager', () => admin({ action: 'assign_campus_manager', campusId: home.id, managerId: NEW_MANAGER })],
    ['provision_manager', () => admin({ action: 'provision_manager', name: 'New', email: 'campus_manager@new.test', campusId: home.id })],
  ]
  for (const [name, run] of replace) {
    await check(`${name} ends the previous manager's access`, async () => {
      home.manager_id = OLD_MANAGER
      const current = db.campuses.find((c: any) => c.id === home.id)
      current.manager_id = OLD_MANAGER
      db.users.find((u: any) => u.id === OLD_MANAGER).campus_id = home.id
      db.users.find((u: any) => u.id === NEW_MANAGER).campus_id = null
      assert.equal((await campus({ action: 'list_students' })).status, 200)
      assert.ok((await run()).status < 300)
      assert.equal(db.campuses.find((c: any) => c.id === home.id).manager_id, NEW_MANAGER)
      assert.equal(db.users.find((u: any) => u.id === NEW_MANAGER).campus_id, home.id)
      assert.equal((await campus({ action: 'list_students' })).status, 403)
    })
  }

  console.log('\n--- 3. Questions ---')
  const realRpc = server.rpc
  const judged = async (id: string) => {
    const r = await resolveQuestionAsync(db.Problem.find((p: any) => p.id === id).slug)
    return 'suite' in r ? r.suite.testCases.length : r.error
  }
  const latestRevision = (id: string) =>
    db.ProblemRevision.filter((r: any) => r.problemId === id).sort((a: any, b: any) => b.version - a.version)[0]
  for (const [who, send, id] of [['super admin', admin, 'mock-prob-1'], ['content manager', content, 'mock-prob-2']] as const) {
    await check(`${who}: a failed save is reported and changes nothing`, async () => {
      const before = tests(id)
      const title = db.Problem.find((p: any) => p.id === id).title
      server.rpc = async () => ({ data: null, error: { code: 'XX000', message: 'simulated failure' } })
      const res = await send({ action: 'update_question', id, title: 'Lost', testCases: [{ input: '1', expectedOutput: '1' }] })
      server.rpc = realRpc
      assert.ok(res.status >= 400)
      assert.equal(res.body.success, false)
      assert.deepEqual(tests(id), before)
      assert.equal(db.Problem.find((p: any) => p.id === id).title, title)
    })
    await check(`${who}: a title-only edit keeps the tests and records them in the revision`, async () => {
      const before = tests(id)
      assert.ok(before[0] > 0)
      assert.equal((await send({ action: 'update_question', id, title: `Renamed by ${who}` })).status, 200)
      assert.deepEqual(tests(id), before)
      assert.equal(db.Problem.find((p: any) => p.id === id).title, `Renamed by ${who}`)
      assert.equal(latestRevision(id).snapshot.testCases.length, before[0])
      assert.ok(Object.keys(latestRevision(id).snapshot.starterCodes).length > 0)
    })
    await check(`${who}: restoring a revision saved without tests keeps the current tests`, async () => {
      const before = tests(id)
      const version = latestRevision(id).version + 1
      db.ProblemRevision.push({ id: `old-${id}`, problemId: id, version, snapshot: { problem: { title: 'Older' }, examples: [], testCases: [], starterCodes: {} } })
      const res = await send({ action: 'restore_question_revision', problemId: id, revisionId: `old-${id}` })
      assert.equal(res.status, 200, JSON.stringify(res.body))
      assert.match(res.body.message, /current tests were kept/)
      assert.deepEqual(tests(id), before)
      assert.equal(db.Problem.find((p: any) => p.id === id).title, 'Older')
    })
    await check(`${who}: new tests replace the old ones, and an earlier revision brings them back`, async () => {
      const before = tests(id)
      const earlier = latestRevision(id).id
      assert.equal((await send({ action: 'update_question', id, testCases: [{ input: '1', expectedOutput: '1', isHidden: true, points: 25 }] })).status, 200)
      assert.deepEqual(tests(id), [1, 1])
      assert.equal(await judged(id), 1, 'the judge uses the new tests at once')
      assert.equal(db.ProblemTestCase.find((t: any) => t.problemId === id).points, 25)
      assert.equal((await send({ action: 'restore_question_revision', problemId: id, revisionId: earlier })).status, 200)
      assert.deepEqual(tests(id), before)
      assert.equal(await judged(id), before[0], 'the judge uses the restored tests at once')
    })
  }

  console.log('\n--- 4. Student deletion ---')
  await check('a failed deletion is reported and audited as failed, and can be retried', async () => {
    const student = db.students.find((s: any) => s.email === 'student@new.test')
    const realFrom = server.from
    server.from = (table: string) => {
      const builder = realFrom.call(server, table)
      if (table === 'students') {
        builder.delete = () => ({ eq: async () => ({ data: null, error: { code: 'XX000', message: 'simulated failure' } }) })
      }
      return builder
    }
    const res = await admin({ action: 'delete_student', studentId: student.id })
    server.from = realFrom
    assert.equal(res.status, 500)
    assert.equal(res.body.success, false)
    assert.ok(user('student@new.test'))
    assert.equal(db.admin_audit_logs.at(-1).status, 'FAILED')

    assert.equal((await admin({ action: 'delete_student', studentId: student.id })).status, 200)
    assert.equal(user('student@new.test'), undefined)
    assert.equal(db.admin_audit_logs.at(-1).status, 'SUCCESS')
  })

  console.log(`\nACCESS AND DATA SAFETY: ${passed} PASSED, ${failed} FAILED`)
  process.exit(failed ? 1 : 0)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
