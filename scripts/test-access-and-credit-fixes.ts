/**
 * Regression tests (no network, no real database):
 *  1. A Campus Manager can only add, assign and delete people of their own campus, and can never change a role.
 *     The Super Admin "add" forms never overwrite the role of an account in use either.
 *  2. A failed account lookup is reported as ERROR, never as "not registered".
 *  3. Submitting the same correct code again records a solve that an earlier attempt failed to save.
 */
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'

process.env.ALLOW_TEST_AUTH_TOKENS = '1'

const { supabaseServer, supabaseAuthServer } = await import('../src/server/feedbackAuth')
const { supabase } = await import('../src/lib/supabase')
const { verifyUserInDatabase } = await import('../src/lib/authService')
const { installMockSupabaseServer } = await import('./mockDatabase')
const { default: campusHandler, resetCampusRateLimitsForTesting } = await import('../src/server/campusHandler')
const { default: superAdminHandler } = await import('../src/server/superAdminHandler')
const { default: submitHandler, resetSubmitStateForTesting } = await import('../src/server/submitHandler')

let failed = 0
async function test(name: string, run: () => Promise<void>) {
  try {
    await run()
    console.log(`  ✅ [PASS] ${name}`)
  } catch (err) {
    failed++
    console.error(`  ❌ [FAIL] ${name}\n     ${err instanceof Error ? err.message : err}`)
  }
}

async function call(handler: any, url: string, token: string, body: unknown, method = 'POST') {
  const req: any = new EventEmitter()
  Object.assign(req, { method, url, body, socket: { remoteAddress: '127.0.0.1' } })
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
    end() {},
  }
  await handler(req, res)
  return { status: res.statusCode as number, body: payload }
}

console.log('\n--- 1. Campus Manager permissions ---')
const db: any = installMockSupabaseServer(supabaseServer as any)
const MANAGER = 'test_auth_campus_manager_synthetic.campus@kalvilearn.test'
const ADMIN = 'test_auth_admin_admin@kalvilearn.test'
const ownCampus = db.campuses[0].id
db.campuses.push({ id: 'campus-b', code: 'B', name: 'Campus B', manager_id: null })

const campus = (body: Record<string, unknown>, token = MANAGER) => {
  resetCampusRateLimitsForTesting()
  return call(campusHandler, '/api/campus', token, body)
}
const userByEmail = (email: string) => db.users.find((u: any) => u.email === email)
function seed(table: 'students' | 'mentors', key: string, campusId: string | null, userCampusId = campusId) {
  const email = `${key}@kalvilearn.test`
  const role = table === 'students' ? 'STUDENT' : 'MENTOR'
  db.users.push({ id: `u-${key}`, email, name: key, role, status: 'ACTIVE', campus_id: userCampusId })
  db[table].push({ id: key, user_id: `u-${key}`, name: key, email, status: 'ACTIVE', campus_id: campusId })
  return email
}
const exists = (id: string) => db.students.some((s: any) => s.id === id)

await test('Adding never changes the role of an existing account', async () => {
  for (const role of ['SUPERADMIN', 'ADMIN', 'CAMPUS_MANAGER', 'CONTENT_MANAGER', 'MENTOR']) {
    const email = `keep-${role.toLowerCase()}@kalvilearn.test`
    db.users.push({ id: `keep-${role}`, email, name: 'Original', role, status: 'ACTIVE', campus_id: ownCampus })
    assert.equal((await campus({ action: 'enroll_student', name: 'Changed', email })).status, 409)
    if (role !== 'MENTOR') assert.equal((await campus({ action: 'add_mentor', name: 'Changed', email })).status, 409)
    assert.deepEqual([userByEmail(email).role, userByEmail(email).name], [role, 'Original'])
    assert.ok(!db.students.some((s: any) => s.email === email))
  }
  const student = seed('students', 'stay-student', ownCampus)
  assert.equal((await campus({ action: 'add_mentor', name: 'Changed', email: student })).status, 409)
  assert.equal(userByEmail(student).role, 'STUDENT')
})

await test('Adding does not reactivate a deactivated account', async () => {
  const email = seed('students', 'deactivated', ownCampus)
  userByEmail(email).status = 'INACTIVE'
  assert.equal((await campus({ action: 'enroll_student', name: 'Back', email })).status, 409)
  assert.equal(userByEmail(email).status, 'INACTIVE')
})

await test('New students and mentors are linked to the manager\'s campus', async () => {
  assert.equal((await campus({ action: 'enroll_student', name: 'N', email: 'new-s@kalvilearn.test', campusId: 'campus-b' })).status, 201)
  assert.equal((await campus({ action: 'add_mentor', name: 'N', email: 'new-m@kalvilearn.test' })).status, 201)
  assert.equal(userByEmail('new-s@kalvilearn.test').campus_id, ownCampus)
  assert.equal(db.students.find((s: any) => s.email === 'new-s@kalvilearn.test').campus_id, ownCampus)
  assert.equal(db.mentors.find((m: any) => m.email === 'new-m@kalvilearn.test').campus_id, ownCampus)
})

await test('A student of another campus cannot be added, assigned or deleted', async () => {
  const email = seed('students', 'other', 'campus-b')
  const profileOnly = seed('students', 'other-profile-only', 'campus-b', null)
  assert.equal((await campus({ action: 'enroll_student', name: 'Mine', email })).status, 409)
  assert.equal((await campus({ action: 'enroll_student', name: 'Mine', email: profileOnly })).status, 409)
  assert.equal((await campus({ action: 'assign_mentor', studentId: 'other', mentorId: null })).status, 403)
  for (const studentId of ['other', 'u-other', 'other-profile-only']) {
    assert.equal((await campus({ action: 'delete_student', studentId })).status, 403)
  }
  assert.ok(exists('other') && userByEmail(email) && exists('other-profile-only'))
})

await test('A mentor of another campus is refused before anything is written', async () => {
  seed('mentors', 'mentor-b', 'campus-b')
  seed('students', 'mine', ownCampus)
  assert.equal((await campus({ action: 'assign_mentor', studentId: 'mine', mentorId: 'mentor-b' })).status, 403)
  const email = 'half@kalvilearn.test'
  assert.equal((await campus({ action: 'enroll_student', name: 'Half', email, mentorId: 'mentor-b' })).status, 403)
  assert.equal((await campus({ action: 'enroll_student', name: 'Half', email, mentorId: 'missing' })).status, 400)
  assert.equal(userByEmail(email), undefined)
})

await test('Own students can be deleted; students without a campus must be linked first', async () => {
  assert.equal((await campus({ action: 'delete_student', studentId: 'mine' })).status, 200)
  assert.ok(!exists('mine'))
  const email = seed('students', 'unlinked', null)
  assert.equal((await campus({ action: 'delete_student', studentId: 'unlinked' })).status, 403)
  assert.equal((await campus({ action: 'enroll_student', name: 'Unlinked', email })).status, 201)
  assert.equal((await campus({ action: 'delete_student', studentId: 'unlinked' })).status, 200)
})

await test('campuses.manager_id wins over the manager\'s own campus_id', async () => {
  const campusB = db.campuses.find((c: any) => c.id === 'campus-b')
  campusB.manager_id = '00000000-0000-4000-a000-000000000004'
  try {
    seed('students', 'old-campus', ownCampus)
    assert.equal((await campus({ action: 'delete_student', studentId: 'old-campus' })).status, 403)
    assert.equal((await campus({ action: 'delete_student', studentId: 'other' })).status, 200)
  } finally {
    campusB.manager_id = null
  }
})

await test('A manager without a campus is refused; an ADMIN is not limited to one campus', async () => {
  const noCampus = 'test_auth_campus_manager_no.campus@kalvilearn.test'
  assert.equal((await campus({ action: 'enroll_student', name: 'X', email: 'x@kalvilearn.test' }, noCampus)).status, 403)
  resetCampusRateLimitsForTesting()
  assert.equal((await call(campusHandler, '/api/campus/students', noCampus, {}, 'GET')).status, 403)
  seed('students', 'admin-target', 'campus-b')
  assert.equal((await campus({ action: 'delete_student', studentId: 'admin-target' }, ADMIN)).status, 200)
})

console.log('\n--- 1b. Super Admin forms ---')
const superAdmin = (body: Record<string, unknown>) =>
  call(superAdminHandler, '/api/super-admin', 'test_auth_superadmin_sgjitbros@gmail.com', body)
const FORMS = { enroll_student: 'STUDENT', provision_mentor: 'MENTOR', provision_manager: 'CAMPUS_MANAGER' }

await test('The forms never change the role of an account in use', async () => {
  for (const [action, formRole] of Object.entries(FORMS)) {
    for (const role of ['STUDENT', 'MENTOR', 'CAMPUS_MANAGER', 'CONTENT_MANAGER', 'ADMIN']) {
      if (role === formRole) continue
      const email = `sa-${action}-${role}@kalvilearn.test`.toLowerCase()
      const row = { id: `${action}-${role}`, email, name: 'Original', role, status: 'INACTIVE', campus_id: ownCampus }
      db.users.push({ ...row })
      const res = await superAdmin({ action, name: 'Changed', email, campusId: 'campus-b' })
      assert.equal(res.status, 409, `${action} on ${role}`)
      assert.match(res.body.message, /Roles & Permissions/)
      assert.deepEqual(userByEmail(email), row)
    }
    const res = await superAdmin({ action, name: 'Changed', email: 'sgjitbros@gmail.com' })
    assert.ok([403, 409].includes(res.status), `${action} on the Super Admin gave ${res.status}`)
    assert.equal(userByEmail('sgjitbros@gmail.com').role, 'SUPERADMIN')
  }
  assert.ok(![...db.students, ...db.mentors].some((p: any) => p.name === 'Changed'))
  assert.equal(db.campuses.find((c: any) => c.id === 'campus-b').manager_id, null)
})

await test('The forms still add new people and update people who already have that role', async () => {
  for (const [action, role] of Object.entries(FORMS)) {
    const email = `sa-new-${role}@kalvilearn.test`.toLowerCase()
    assert.equal((await superAdmin({ action, name: 'First', email, campusId: ownCampus })).status, 201)
    assert.equal((await superAdmin({ action, name: 'Second', email })).status, 201)
    const { name, role: savedRole, campus_id } = userByEmail(email)
    assert.deepEqual([name, savedRole, campus_id], ['Second', role, ownCampus])
  }
})

await test('A deleted account can be added again and is no longer marked as deleted', async () => {
  const email = 'sa-deleted@kalvilearn.test'
  db.users.push({ id: 'sa-deleted', email, name: 'Old', role: 'MENTOR', status: 'INACTIVE', deleted_at: 'x', campus_id: null })
  assert.equal((await superAdmin({ action: 'enroll_student', name: 'Back', email })).status, 201)
  const user = userByEmail(email)
  assert.deepEqual([user.role, user.status, user.deleted_at], ['STUDENT', 'ACTIVE', null])
})

await test('Saving belt details only sends columns that the Belt table has', async () => {
  const belt = db.Belt[0]
  const before = Object.keys(belt)
  assert.equal((await superAdmin({ action: 'update_belt', id: belt.id, title: 'New Title' })).status, 200)
  assert.equal(db.Belt[0].title, 'New Title')
  assert.deepEqual(Object.keys(db.Belt[0]).filter((column) => !before.includes(column)), [])
  assert.equal((await superAdmin({ action: 'update_belt', id: belt.id })).status, 400)
})

await test('The mentor belt list has an entry for every belt', async () => {
  const { BELT_DEFINITIONS, getBeltDefinitions } = await import('../src/lib/mentorService')
  assert.deepEqual(BELT_DEFINITIONS.map((belt) => belt), getBeltDefinitions())
})

console.log('\n--- 2. Account check during a database failure ---')
let lookup: () => Promise<any>
;(supabase as any).from = () => {
  const q: any = { select: () => q, eq: () => q, ilike: () => q, maybeSingle: () => lookup() }
  return q
}
const verify = () => verifyUserInDatabase({ email: 'someone@kalvilearn.test', authUid: 'uid-1' }, { bypassCache: true })

await test('Query errors and network failures are reported as ERROR', async () => {
  lookup = async () => ({ data: null, error: { message: 'down' } })
  assert.deepEqual(await verify(), { allowed: false, reason: 'ERROR' })
  lookup = async () => {
    throw new Error('fetch failed')
  }
  assert.deepEqual(await verify(), { allowed: false, reason: 'ERROR' })
  lookup = () => new Promise(() => {})
  assert.deepEqual(await verify(), { allowed: false, reason: 'ERROR' }, 'timeout')
})

await test('A successful lookup without a match is still "not registered"', async () => {
  lookup = async () => ({ data: null, error: null })
  assert.deepEqual(await verify(), { allowed: false, reason: 'ACCOUNT_NOT_REGISTERED' })
})

console.log('\n--- 3. Credit when the same code is submitted again ---')
const jwtPart = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url')
const STUDENT_JWT = `${jwtPart({ alg: 'HS256', typ: 'JWT' })}.${jwtPart({ sub: 'auth-1' })}.signature`
const submissions: any[] = []
const progress: any[] = []
let progressWriteFails = false
;(supabaseAuthServer.auth as any).getUser = async () => ({
  data: { user: { id: 'auth-1', email: 's@kalvilearn.test', email_confirmed_at: 'x', app_metadata: { provider: 'google' } } },
  error: null,
})
;(supabaseServer as any).rpc = async () => ({ data: null, error: { code: '42883', message: 'missing' } })
;(supabaseServer as any).from = (table: string) => {
  const filters: Record<string, unknown> = {}
  let insert: any
  let update: any
  const run = async (): Promise<any> => {
    if (table === 'users') return { data: { id: 'u1', email: 's@kalvilearn.test', name: 'S', role: 'STUDENT', status: 'ACTIVE' }, error: null }
    if (table === 'Problem') return { data: { id: 'p1', slug: 'belt-1-q1-arithmetic-check-v1', beltId: 'belt-1', learningUnitId: null }, error: null }
    const rows = table === 'Submission' ? submissions : table === 'UserProgress' ? progress : []
    if ((insert || update) && table === 'UserProgress' && progressWriteFails) return { data: null, error: { code: '08006' } }
    if (insert) {
      if (table === 'Submission' && rows.some((r) => r.idempotencyKey === insert.idempotencyKey)) {
        return { data: null, error: { code: '23505', message: 'duplicate key' } }
      }
      rows.push({ ...insert })
      return { data: insert, error: null }
    }
    const match = rows.find((r) => Object.entries(filters).every(([k, v]) => r[k] === v)) || null
    if (update && match) Object.assign(match, update)
    return { data: match, error: null }
  }
  const q: any = {
    select: () => q,
    is: () => q,
    order: () => q,
    limit: () => q,
    eq: (k: string, v: unknown) => ((filters[k] = v), q),
    insert: (row: any) => ((insert = row), q),
    update: (row: any) => ((update = row), q),
    maybeSingle: run,
    single: run,
    then: (ok: any, bad: any) => run().then(ok, bad),
  }
  return q
}
const submit = async () => {
  const code = "const [a, b, c] = require('fs').readFileSync(0, 'utf8').trim().split(/\\s+/).map(Number)\nconsole.log((a + b) * c - b)"
  const res = await call(submitHandler, '/api/submit', STUDENT_JWT, {
    questionSlug: 'belt-1-q1-arithmetic-check-v1',
    language: 'nodejs',
    code,
  })
  assert.equal(res.body.status, 'ACCEPTED')
  return res.body.persistence
}

await test('An immediate retry records the solve after the first progress write failed', async () => {
  progressWriteFails = true
  const first = await submit()
  assert.deepEqual([first.saved, first.progressUpdated, first.xpEarned], [true, false, 0])
  progressWriteFails = false
  const second = await submit()
  assert.deepEqual([second.saved, second.progressUpdated, second.xpEarned], [true, true, 50])
  assert.equal(second.submissionId, first.submissionId)
  assert.deepEqual([submissions.length, progress.length, progress[0].status], [1, 1, 'SOLVED'])
})

await test('Further repeats never award XP twice or add attempts', async () => {
  resetSubmitStateForTesting()
  const again = await submit()
  assert.deepEqual([again.saved, again.progressUpdated, again.xpEarned], [true, true, 0])
  assert.deepEqual([submissions.length, progress.length, progress[0].attempts], [1, 1, 1])
})

await test('Code stored as failed is corrected and credited once it passes', async () => {
  resetSubmitStateForTesting()
  progress.length = 0
  Object.assign(submissions[0], { status: 'FAILED', passedTests: 4 })
  assert.equal((await submit()).xpEarned, 50)
  assert.deepEqual([submissions[0].status, submissions[0].passedTests, progress.length], ['PASSED', 10, 1])
})

console.log(failed ? `\n❌ ${failed} test(s) failed` : '\n✅ All access and credit tests passed')
process.exit(failed ? 1 : 0)
