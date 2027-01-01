/**
 * The Revise page keeps a solved question after it has left Practice, but must not offer to open it again: its page no
 * longer exists. Renders the real page; the server's answers are made up here, so no network is needed.
 */
import assert from 'node:assert'
import { GlobalWindow } from 'happy-dom'
import { act, createElement } from 'react'

const page = new GlobalWindow({ url: 'http://localhost/revise' }) as any
Object.assign(globalThis, { window: page, document: page.document, localStorage: page.localStorage, CustomEvent: page.CustomEvent, IS_REACT_ACT_ENVIRONMENT: true })

async function main() {
  const { createRoot } = await import('react-dom/client')
  const { MemoryRouter } = await import('react-router-dom')
  const { RevisePage } = await import('../src/pages/RevisePage')
  const { getBuiltInCatalog } = await import('../src/lib/builtInPractice')
  const { clearPracticeCatalogCache, loadPracticeCatalog } = await import('../src/lib/practiceCatalog')

  const OPEN = 'belt-1-q1-arithmetic-check-v1'
  const REMOVED = 'finding-the-runner-up-on-the-leaderboard'
  const belts = getBuiltInCatalog().belts.map((b) => ({ ...b, problems: b.problems.filter((p) => p.slug !== REMOVED) }))
  let serverIsUp = true
  globalThis.fetch = (async () => {
    if (!serverIsUp) throw new TypeError('Failed to fetch')
    return new Response(JSON.stringify({ success: true, data: { belts } }), { status: 200 })
  }) as any

  /** Shows the page to a student who solved this question in Python, without saved code, so that both links can appear. */
  async function revise(slug: string) {
    const solved = (solvedSlugs: string[]) => ({ solvedSlugs, xp: 0 })
    const languageProgress = { python: solved([slug]), java: solved([]), nodejs: solved([]), cpp: solved([]) }
    page.localStorage.setItem('kalvi_learn_user_state_v3', JSON.stringify({ progress: {}, submissions: [], languageProgress }))
    clearPracticeCatalogCache()
    const container = page.document.createElement('div')
    const root = createRoot(container)
    await act(async () => root.render(createElement(MemoryRouter, null, createElement(RevisePage))))
    await act(async () => void (await loadPracticeCatalog()))
    const text: string = container.textContent
    const links = [...container.querySelectorAll('button, a')].filter((e: any) => /^(Solve|Re-attempt) in/.test(e.textContent.trim())).length
    await act(async () => root.unmount())
    return { links, saysItLeft: text.includes('No longer in Practice'), isListed: text.includes('Problem Description') }
  }

  let failed = 0
  async function check(name: string, fn: () => Promise<void>) {
    try {
      await fn()
      console.log(`  ✓ ${name}`)
    } catch (err: any) {
      failed++
      console.error(`  ✗ ${name}\n    ${err.message}`)
    }
  }

  await check('a question in Practice can be opened again', async () => {
    assert.deepEqual(await revise(OPEN), { links: 2, saysItLeft: false, isListed: true })
  })
  await check('a question that left Practice stays listed, without links to its page', async () => {
    assert.deepEqual(await revise(REMOVED), { links: 0, saysItLeft: true, isListed: true })
  })
  await check('without a server, the built-in questions can still be opened', async () => {
    serverIsUp = false
    assert.deepEqual(await revise(REMOVED), { links: 2, saysItLeft: false, isListed: true })
  })

  console.log(`\nREVISE PAGE: ${3 - failed} PASSED, ${failed} FAILED`)
  process.exit(failed ? 1 : 0)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
