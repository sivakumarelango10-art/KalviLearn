import { useEffect, useSyncExternalStore } from 'react'
import shippedBelts from './problems.json'

/**
 * Practice content as students get it: the problems that ship with the app, plus whatever admins have changed since
 * (GET /api/practice). Everything that shows Practice reads it from here, so all pages agree.
 * Without a connection to that endpoint the shipped problems are used as they are.
 */

export interface PracticeBankProblem {
  id: string
  slug: string
  order: number
  title: string
  difficulty: string
  description: string
  inputFormat: string
  outputFormat: string
  constraints?: string
  subdivision?: string
  globalNumber?: number
  learningUnitId?: string
  legacySlug?: string
  explanation?: string
  exampleExplanation?: string
  examples: Array<{ input: string; output: string; explanation?: string }>
  starterCodes: Record<string, string | undefined>
  testCases: Array<{ testIndex: number; input?: string; expectedOutput?: string; isHidden?: boolean }>
  isActive?: boolean
  canonicalProblemId?: string | null
}

export interface PracticeBankBelt {
  order: number
  name: string
  title: string
  description: string
  color: string
  problems: PracticeBankProblem[]
}

type EditedQuestion = Omit<PracticeBankProblem, 'id'> & {
  beltOrder: number
  /** False if only the status was changed, never the content. */
  isEdited: boolean
}

/** Response of GET /api/practice (see src/server/practiceContent.ts). */
export interface PracticeEdits {
  questions: EditedQuestion[]
  hiddenSlugs: string[]
  belts: Array<{ order: number; title?: string; description?: string; color?: string }>
}

const SHIPPED_BELTS = shippedBelts as PracticeBankBelt[]
const REFRESH_MS = 30_000
/** Pages never wait longer than this; later results still appear when they arrive. */
const MAX_WAIT_MS = 2_500

let bank = SHIPPED_BELTS
let editsJson = ''
let version = 0
let checkedAt = 0
let inFlight: Promise<void> | null = null
const listeners = new Set<() => void>()

function applyQuestion(
  { beltOrder: _beltOrder, isEdited, ...edited }: EditedQuestion,
  shipped?: PracticeBankProblem
): PracticeBankProblem {
  if (!shipped) return { ...edited, id: edited.slug }
  // An admin published it, so the practice archive flag no longer hides it.
  const published = { isActive: true, canonicalProblemId: null }
  if (!isEdited) return { ...shipped, ...published }
  return {
    ...shipped,
    ...published,
    ...edited,
    // Older database copies kept the example's explanation where the constraints belong.
    constraints: edited.constraints === shipped.explanation ? shipped.constraints : edited.constraints,
    explanation: edited.examples[0]?.explanation,
    exampleExplanation: edited.examples[0]?.explanation,
  }
}

export function mergePracticeEdits(belts: PracticeBankBelt[], edits: PracticeEdits): PracticeBankBelt[] {
  const shipped = new Map(belts.flatMap((b) => b.problems.map((p) => [p.slug, p] as const)))
  const replaced = new Set([...edits.hiddenSlugs, ...edits.questions.map((q) => q.slug)])
  return belts.map((belt) => {
    const { title, description, color } = { ...belt, ...edits.belts.find((b) => b.order === belt.order) }
    const edited = edits.questions
      .filter((q) => q.beltOrder === belt.order)
      .map((q) => applyQuestion(q, shipped.get(q.slug)))
    const isNew = (p: PracticeBankProblem) => Number(!shipped.has(p.slug))
    const problems = [...belt.problems.filter((p) => !replaced.has(p.slug)), ...edited].sort(
      (a, b) => a.order - b.order || isNew(a) - isNew(b) || a.title.localeCompare(b.title)
    )
    return { ...belt, title, description, color, problems }
  })
}

/** Every belt with its problems. Stays the same object until the content changes. */
export function getPracticeBank(): PracticeBankBelt[] {
  return bank
}

/** Null restores the shipped problems. */
export function setPracticeEdits(edits: PracticeEdits | null): void {
  const json = edits ? JSON.stringify(edits) : ''
  if (json === editsJson) return
  editsJson = json
  bank = edits ? mergePracticeEdits(SHIPPED_BELTS, edits) : SHIPPED_BELTS
  version++
  listeners.forEach((notify) => notify())
}

export function isPracticeContentFresh(): boolean {
  return typeof window === 'undefined' || Date.now() - checkedAt < REFRESH_MS
}

/** Fetches admin changes unless that happened moments ago. Never throws. */
export async function loadPracticeContent(): Promise<void> {
  if (isPracticeContentFresh()) return
  inFlight ??= fetch('/api/practice', { signal: AbortSignal.timeout(15_000) })
    .then(async (res) => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const { data } = await res.json()
      if (!Array.isArray(data?.questions)) throw new Error('Unexpected response')
      setPracticeEdits(data)
    })
    .catch((err) => console.warn('Practice updates could not be loaded:', err?.message || err))
    .finally(() => {
      checkedAt = Date.now()
      inFlight = null
    })
  await Promise.race([inFlight, new Promise((resolve) => setTimeout(resolve, MAX_WAIT_MS))])
}

/** For tools that just changed content and want to see it right away. */
export function refreshPracticeContent(): Promise<void> {
  checkedAt = 0
  return loadPracticeContent()
}

const subscribe = (notify: () => void) => {
  listeners.add(notify)
  return () => {
    listeners.delete(notify)
  }
}

/** Loads admin changes and re-renders when Practice content changes. Use the result as a memo dependency. */
export function usePracticeContentVersion(): number {
  useEffect(() => {
    void loadPracticeContent()
  }, [])
  return useSyncExternalStore(subscribe, () => version, () => version)
}
