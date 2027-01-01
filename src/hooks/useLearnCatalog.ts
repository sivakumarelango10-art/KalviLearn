import { useEffect, useState } from 'react'
import {
  getKnownLearnCatalog,
  getKnownLearnQuestion,
  loadLearnCatalog,
  loadLearnQuestion,
  type LearnCatalog,
} from '@/lib/learnCatalog'
import { useLoadedQuestion } from './useLoadedQuestion'

/** The Learn questions by topic: what is already known at once, then the database's version as soon as it arrives. */
export function useLearnCatalog(): LearnCatalog {
  const [catalog, setCatalog] = useState<LearnCatalog>(getKnownLearnCatalog)

  useEffect(() => {
    let isCurrent = true
    void loadLearnCatalog().then((loaded) => {
      if (isCurrent && loaded) setCatalog(loaded)
    })
    return () => {
      isCurrent = false
    }
  }, [])

  return catalog
}

export function useLearnQuestion(topicSlug: string | undefined, slug: string | undefined) {
  return useLoadedQuestion(
    topicSlug && slug ? `${topicSlug}:${slug}` : undefined,
    () => getKnownLearnQuestion(topicSlug!, slug!),
    () => loadLearnQuestion(topicSlug!, slug!)
  )
}
