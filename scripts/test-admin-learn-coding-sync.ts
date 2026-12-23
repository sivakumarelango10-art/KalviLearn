/**
 * Super Admin > Content must show the same content students see: Learn Coding the topics
 * of Learn > Coding, and Practice Coding the belts of Practice. Renders both sides and
 * compares them.
 */
import assert from 'node:assert/strict'
import fs from 'node:fs'

const store = new Map<string, string>()
;(globalThis as any).localStorage ??= {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
}
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { CodingTopicsPage } from '../src/pages/learn/CodingTopicsPage'
import { SuperAdminLearnCodingPage } from '../src/pages/super-admin/SuperAdminLearnCodingPage'
import { LanguagePracticePage } from '../src/pages/LanguagePracticePage'
import { SuperAdminPracticeCodingPage } from '../src/pages/super-admin/SuperAdminPracticeCodingPage'
import { CURRICULA } from '../src/data/curriculum/index'
import { PRACTICE_BELT_COUNT, getPracticeProblemCount } from '../src/data/practiceTotals'
import { setPracticeArchiveEnabled } from '../src/lib/featureFlags'
import { CODING_QUESTION_COUNT, CODING_TOPICS } from '../src/coding/topics'
import { getAllLearnQuestions, getAllLearnTopics, getLearnQuestionsByTopic } from '../src/data/learn/coding'

const h = React.createElement
const render = (Page: React.ComponentType, url: string, path = url) =>
  renderToStaticMarkup(
    h(MemoryRouter, { initialEntries: [url] }, h(Routes, null, h(Route, { path, element: h(Page) })))
  )

const text = (html: string) =>
  html
    .replace(/<[^>]+>/g, '\n')
    .replace(/&amp;/g, '&')
    .replace(/&#x27;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')

const ADMIN_URL = '/super-admin/content/learn-coding'
const ADMIN_PATH = 'content/learn-coding/:topicId?/:slug?'
const renderAdmin = (sub = '') => render(SuperAdminLearnCodingPage, ADMIN_URL + sub, `/super-admin/${ADMIN_PATH}`)
assert.ok(
  fs.readFileSync(new URL('../src/app/routes/index.tsx', import.meta.url), 'utf8').includes(`path: '${ADMIN_PATH}'`),
  'the app must route topic and problem links to the admin page'
)
const topics = getAllLearnTopics()

const orderOf = (page: string, values: string[]) =>
  values.map((value) => {
    const at = page.indexOf(value)
    assert.notEqual(at, -1, `"${value}" is missing from the page`)
    return at
  })
const assertAscending = (positions: number[], what: string) =>
  assert.deepEqual(positions, [...positions].sort((a, b) => a - b), `${what} are out of order`)

// 1. Same topics, descriptions, counts and order on both pages
const student = text(render(CodingTopicsPage, '/learn/coding'))
const admin = text(renderAdmin())
assert.equal(topics.length, 24)
for (const [name, page] of [['student', student], ['admin', admin]] as const) {
  assertAscending(orderOf(page, topics.map((t) => t.description)), `${name} topics`)
  for (const topic of topics) assert.ok(page.includes(topic.title), `${name} page lacks "${topic.title}"`)
  assert.equal(page.match(/\b20\s+Problems\b/g)?.length, 24, `${name} page must show 20 problems for each topic`)
}
console.log('PASS: admin and student pages list the same 24 topics with 20 problems each')

// 2. Every topic opens to the same problems students get
for (const topic of topics) {
  const page = text(renderAdmin(`/${topic.slug}`))
  const questions = getLearnQuestionsByTopic(topic.slug)
  assertAscending(orderOf(page, questions.map((q) => `${q.order}. ${q.title}\n`)), `${topic.slug} problems`)
}
console.log('PASS: each admin topic lists the same problems as the student topic')

// 3. A linked problem opens; unknown values fall back instead of breaking
const second = getLearnQuestionsByTopic('loops')[1]
const linked = renderAdmin(`/loops/${second.slug}`)
assert.ok(linked.includes(`href="/learn/coding/loops/${second.slug}"`), 'must open the linked problem')
assert.ok(renderAdmin('/nope').includes('learn-coding-topics-heading'))
console.log('PASS: topic and problem links work, unknown topics show the topic list')

// 4. The lightweight list and count used by the Content Hub match the question bank
assert.deepEqual(
  CODING_TOPICS.map(({ id, title, description }) => ({ id, title, description })),
  topics.map(({ id, title, description }) => ({ id, title, description }))
)
assert.equal(CODING_QUESTION_COUNT, getAllLearnQuestions().length)
console.log('PASS: Content Hub topic and problem counts match the question bank')

// 5. Practice: same belts, problems and order as the student page, in every language and
//    in both the full (500) and archived (58) modes
const PRACTICE_PATH = 'content/practice-coding/:beltId?/:slug?'
assert.ok(
  fs.readFileSync(new URL('../src/app/routes/index.tsx', import.meta.url), 'utf8').includes(`path: '${PRACTICE_PATH}'`),
  'the app must route belt and problem links to the admin page'
)
const renderPractice = (sub = '') =>
  render(SuperAdminPracticeCodingPage, `/super-admin/content/practice-coding${sub}`, `/super-admin/${PRACTICE_PATH}`)
for (const archived of [false, true]) {
  setPracticeArchiveEnabled(archived)
  const belts = CURRICULA.python.belts
  const slugs = belts.map((b) => b.problems.map((p) => p.slug))
  for (const c of Object.values(CURRICULA)) {
    assert.deepEqual(c.belts.map((b) => b.problems.map((p) => p.slug)), slugs, `${c.name} has different problems`)
  }
  assert.equal(belts.length, PRACTICE_BELT_COUNT)
  assert.equal(slugs.flat().length, getPracticeProblemCount())

  const studentPractice = text(render(LanguagePracticePage, '/practice/python', '/practice/:lang'))
  const adminPractice = text(renderPractice())
  assertAscending(orderOf(studentPractice, belts.map((b) => `${b.name}\n`)), 'student belts')
  assertAscending(orderOf(adminPractice, belts.map((b) => `${b.name}\n`)), 'admin belts')
  for (const belt of belts) {
    const page = text(renderPractice(`/belt-${belt.order}`))
    assertAscending(orderOf(page, belt.problems.map((p) => `${p.order}. ${p.title}\n`)), `${belt.name} problems`)
    for (const p of belt.problems) assert.ok(studentPractice.includes(p.title), `student page lacks "${p.title}"`)
  }
}
setPracticeArchiveEnabled(null)
const linkedProblem = CURRICULA.python.belts[1].problems[2]
assert.ok(renderPractice(`/belt-2/${linkedProblem.slug}`).includes(`href="/practice/python/${linkedProblem.slug}"`))
console.log('PASS: admin Practice shows the same belts and problems as students, in every language')
process.exit(0)
