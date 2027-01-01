import { useCallback, useEffect, useState } from 'react'

export type QuestionState<T> =
  | { status: 'loading' | 'missing' | 'unavailable'; question: null }
  | { status: 'ready'; question: T }

type Answer<T> = { kind: 'ok'; question: T } | { kind: 'missing' } | { kind: 'unavailable' }

const LOADING = { status: 'loading', question: null } as const

/**
 * One question for a workspace. It stays 'loading' until the final version is known, so the text and the starter code never
 * change under a student who has begun to type. `key` names the question; without one nothing is loaded.
 */
export function useLoadedQuestion<T>(
  key: string | undefined,
  getKnown: () => T | null,
  load: () => Promise<Answer<T>>
): QuestionState<T> & { retry: () => void } {
  const [answer, setAnswer] = useState<{ key?: string; state: QuestionState<T> }>(() => {
    const known = key ? getKnown() : null
    return { key, state: known ? { status: 'ready', question: known } : LOADING }
  })
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    if (!key) return
    let isCurrent = true
    void load().then((result) => {
      if (!isCurrent) return
      setAnswer({
        key,
        state: result.kind === 'ok' ? { status: 'ready', question: result.question } : { status: result.kind, question: null },
      })
    })
    return () => {
      isCurrent = false
    }
    // `load` belongs to `key`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, attempt])

  const retry = useCallback(() => {
    setAnswer({ state: LOADING })
    setAttempt((n) => n + 1)
  }, [])

  // The answer for the previous question is never shown for the next one.
  return { ...(answer.key === key ? answer.state : LOADING), retry }
}
