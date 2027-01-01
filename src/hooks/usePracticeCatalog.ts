import { useEffect, useState } from 'react'
import type { CatalogProblemDetail, PracticeCatalog } from '@/lib/builtInPractice'
import {
  getKnownPracticeCatalog,
  getKnownPracticeProblem,
  loadPracticeCatalog,
  loadPracticeProblem,
} from '@/lib/practiceCatalog'
import { useLoadedQuestion } from './useLoadedQuestion'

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

/** One question for the workspace. */
export function usePracticeProblem(slug: string | undefined) {
  return useLoadedQuestion<CatalogProblemDetail>(
    slug,
    () => getKnownPracticeProblem(slug!),
    () => loadPracticeProblem(slug!)
  )
}
