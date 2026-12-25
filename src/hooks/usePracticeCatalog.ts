import { useCallback, useEffect, useState } from 'react'
import type { CatalogProblemDetail, PracticeCatalog } from '@/lib/builtInPractice'
import {
  getKnownPracticeCatalog,
  getKnownPracticeProblem,
  loadPracticeCatalog,
  loadPracticeProblem,
} from '@/lib/practiceCatalog'

/** The Practice catalogue: what is already known at once, then the database's version as soon as it arrives. */
export function usePracticeCatalog(): PracticeCatalog {
  const [catalog, setCatalog] = useState<PracticeCatalog>(getKnownPracticeCatalog)

  useEffect(() => {
    let isCurrent = true
    void loadPracticeCatalog().then((loaded) => {
      if (isCurrent && loaded) setCatalog(loaded)
    })
    return () => {
      isCurrent = false
    }
  }, [])

  return catalog
}

export type PracticeProblemState =
  | { status: 'loading' | 'missing' | 'unavailable'; problem: null }
  | { status: 'ready'; problem: CatalogProblemDetail }

const LOADING: PracticeProblemState = { status: 'loading', problem: null }

/**
 * One question for the workspace. It stays 'loading' until the final version is known, so the text and the starter code never
 * change under a student who has begun to type.
 */
export function usePracticeProblem(slug: string | undefined): PracticeProblemState & { retry: () => void } {
  const [answer, setAnswer] = useState<{ slug?: string; state: PracticeProblemState }>(() => {
    const known = slug ? getKnownPracticeProblem(slug) : null
    return { slug, state: known ? { status: 'ready', problem: known } : LOADING }
  })
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    if (!slug) return
    let isCurrent = true
    void loadPracticeProblem(slug).then((result) => {
      if (!isCurrent) return
      setAnswer({
        slug,
        state: result.kind === 'ok' ? { status: 'ready', problem: result.problem } : { status: result.kind, problem: null },
      })
    })
    return () => {
      isCurrent = false
    }
  }, [slug, attempt])

  const retry = useCallback(() => {
    setAnswer({ state: LOADING })
    setAttempt((n) => n + 1)
  }, [])

  // The answer for the previous question is never shown for the next one.
  return { ...(answer.slug === slug ? answer.state : LOADING), retry }
}
