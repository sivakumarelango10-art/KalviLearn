import { getCurriculum, getProblemByLanguageAndSlug, normalizeLanguageSlug } from '../data/curriculum/index'
import type { SafeProblemDetail, BeltCurriculumSummary, SafeProblemSummary } from '../server/curriculumHandler'

export interface PracticeCurriculumResponse {
  success: boolean
  version?: string
  total?: number
  page?: number
  limit?: number
  totalPages?: number
  belts?: BeltCurriculumSummary[]
  problems?: SafeProblemSummary[]
  fallback?: boolean
  error?: string
}

export interface PracticeProblemResponse {
  success: boolean
  data?: SafeProblemDetail
  fallback?: boolean
  error?: string
}

let cachedCurriculum: { etag?: string; data: PracticeCurriculumResponse; timestamp: number } | null = null
const CLIENT_CACHE_TTL_MS = 60 * 1000 // 60 seconds

const problemCache = new Map<string, { etag?: string; data: SafeProblemDetail; timestamp: number }>()

/**
 * Clears all client-side cached curriculum data.
 */
export function clearClientCurriculumCache(): void {
  cachedCurriculum = null
  problemCache.clear()
}

/**
 * Asynchronously retrieves the practice curriculum from the authoritative database API (/api/curriculum/practice).
 * Employs Stale-While-Revalidate caching with ETag support and gracefully falls back to local
 * bundled curriculum during network partitions or offline development.
 */
export async function fetchPracticeCurriculum(options?: {
  belt?: number | string
  difficulty?: string
  lang?: string
  forceRefresh?: boolean
}): Promise<PracticeCurriculumResponse> {
  const { belt, difficulty, lang, forceRefresh } = options || {}

  // Check in-memory client cache
  if (!forceRefresh && !belt && !difficulty && !lang && cachedCurriculum) {
    if (Date.now() - cachedCurriculum.timestamp < CLIENT_CACHE_TTL_MS) {
      return cachedCurriculum.data
    }
  }

  const searchParams = new URLSearchParams()
  if (belt !== undefined && belt !== null) searchParams.set('belt', String(belt))
  if (difficulty) searchParams.set('difficulty', difficulty)
  if (lang) searchParams.set('lang', lang)

  const baseUrl = typeof window !== 'undefined' ? '' : (process.env.VITE_APP_URL || 'http://localhost:5173')
  const url = `${baseUrl}/api/curriculum/practice${searchParams.toString() ? `?${searchParams.toString()}` : ''}`

  try {
    const headers: Record<string, string> = {
      'Accept': 'application/json',
    }
    if (!forceRefresh && cachedCurriculum?.etag) {
      headers['If-None-Match'] = cachedCurriculum.etag
    }

    const res = await fetch(url, { headers })

    if (res.status === 304 && cachedCurriculum) {
      cachedCurriculum.timestamp = Date.now()
      return cachedCurriculum.data
    }

    if (res.ok) {
      const data: PracticeCurriculumResponse = await res.json()
      const etag = res.headers.get('etag') || undefined
      if (!belt && !difficulty && !lang) {
        cachedCurriculum = { etag, data, timestamp: Date.now() }
      }
      return data
    }
  } catch (err) {
    console.warn('[practiceCurriculumService] Failed to fetch live curriculum, using local fallback:', err)
  }

  // Graceful Local Fallback
  const currentLang = normalizeLanguageSlug(lang)
  const localCurriculum = getCurriculum(currentLang)

  const belts: BeltCurriculumSummary[] = localCurriculum.belts.map((b) => ({
    id: `belt-${b.order}`,
    order: b.order,
    name: b.name,
    title: b.title,
    description: b.description || '',
    color: b.color,
    totalProblems: b.problems.length,
    problems: b.problems.map((p) => ({
      id: p.id,
      slug: p.slug,
      title: p.title,
      difficulty: p.difficulty,
      order: p.order,
      beltId: `belt-${b.order}`,
      beltOrder: b.order,
      beltName: b.name,
      beltColor: b.color,
      timeLimitMs: 2000,
      memoryLimitMb: 256,
      supportedLanguages: ['python', 'nodejs', 'cpp', 'java'],
    })),
  }))

  const allProblems = belts.flatMap((b) => b.problems)

  return {
    success: true,
    fallback: true,
    version: 'local-fallback',
    total: allProblems.length,
    belts,
    problems: allProblems,
  }
}

/**
 * Fetches authoritative problem detail by slug from /api/curriculum/practice?slug=:slug.
 */
export async function fetchPracticeProblemBySlug(
  slug: string,
  options?: { lang?: string; forceRefresh?: boolean }
): Promise<PracticeProblemResponse> {
  const { lang, forceRefresh } = options || {}
  const cacheKey = `${slug}:${lang || 'all'}`

  if (!forceRefresh && problemCache.has(cacheKey)) {
    const entry = problemCache.get(cacheKey)!
    if (Date.now() - entry.timestamp < CLIENT_CACHE_TTL_MS) {
      return { success: true, data: entry.data }
    }
  }

  try {
    const baseUrl = typeof window !== 'undefined' ? '' : (process.env.VITE_APP_URL || 'http://localhost:5173')
    const res = await fetch(`${baseUrl}/api/curriculum/practice?slug=${encodeURIComponent(slug)}`)
    if (res.ok) {
      const json = await res.json()
      if (json.success && json.data) {
        problemCache.set(cacheKey, { data: json.data, timestamp: Date.now() })
        return { success: true, data: json.data }
      }
    }
  } catch (err) {
    console.warn(`[practiceCurriculumService] Failed to fetch problem "${slug}", using local fallback:`, err)
  }

  // Fallback to local
  const currentLang = normalizeLanguageSlug(lang)
  const localProblem = getProblemByLanguageAndSlug(currentLang, slug)
  if (localProblem) {
    const safeDetail: SafeProblemDetail = {
      id: (localProblem as any).learningUnitId || localProblem.id,
      slug: localProblem.slug,
      title: localProblem.title,
      difficulty: localProblem.difficulty,
      order: localProblem.order,
      beltId: `belt-${localProblem.belt}`,
      beltOrder: localProblem.belt,
      beltName: localProblem.beltName,
      beltColor: localProblem.beltColor,
      timeLimitMs: 2000,
      memoryLimitMb: 256,
      supportedLanguages: ['python', 'nodejs', 'cpp', 'java'],
      description: localProblem.description,
      inputFormat: localProblem.inputFormat,
      outputFormat: localProblem.outputFormat,
      constraints: (localProblem as any).constraints || (localProblem as any).explanation || '',
      exampleExplanation: localProblem.exampleExplanation || null,
      examples: (localProblem.examples || []).map((e, i) => ({
        displayOrder: i + 1,
        input: e.input,
        expectedOutput: e.output,
        explanation: e.explanation || null,
      })),
      starterCodes: {
        [currentLang]: localProblem.starterCode,
      },
    }
    return { success: true, fallback: true, data: safeDetail }
  }

  return { success: false, error: `Problem "${slug}" not found` }
}
