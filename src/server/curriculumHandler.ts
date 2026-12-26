import { createHash } from 'crypto'
import type { IncomingMessage, ServerResponse } from 'http'
import { applyCors, RateLimiter } from './httpSecurity'
import { supabaseServer } from './feedbackAuth'
import problemsData from '../data/problems.json'
import { findBuiltInProblem, getBuiltInCatalog, toBuiltInDetail } from '../lib/builtInPractice'
import { canReadPracticeDatabase, getStudentCatalog, getStudentProblem } from './studentPractice'
import { getStudentLearnCatalog, getStudentLearnQuestion } from './studentLearn'
import { findLearnTopic } from '../lib/learnQuestions'

// Rate limiter: 180 requests/minute per IP for curriculum browsing
const ipLimiter = new RateLimiter(180, 60_000)

export function resetCurriculumRateLimitsForTesting() {
  ipLimiter.reset()
}

// ─── Cache Management ────────────────────────────────────────────────────────

interface CacheEntry {
  etag: string
  version: string
  timestamp: number
  payload: unknown
}

const cacheMap = new Map<string, CacheEntry>()
const CACHE_TTL_MS = 60 * 1000 // 60 seconds TTL

/**
 * Authoritatively invalidates all cached curriculum payloads.
 * Invoked by Super Admin and Content Manager handlers whenever a question,
 * belt, starter code, or example is created, updated, published, or reordered.
 */
export function invalidateCurriculumCache(): void {
  cacheMap.clear()
}

/**
 * Returns current size of curriculum cache (for diagnostics/tests).
 */
export function getCurriculumCacheSize(): number {
  return cacheMap.size
}

// ─── Types ──────────────────────────────────────────────────────────────────

export interface SafeProblemSummary {
  id: string
  slug: string
  title: string
  difficulty: string
  order: number
  beltId: string | null
  beltOrder: number
  beltName: string
  beltColor: string
  timeLimitMs: number
  memoryLimitMb: number
  supportedLanguages: string[]
}

export interface SafeProblemDetail extends SafeProblemSummary {
  description: string
  inputFormat: string
  outputFormat: string
  constraints: string
  exampleExplanation?: string | null
  examples: Array<{
    displayOrder: number
    input: string
    expectedOutput: string
    explanation?: string | null
  }>
  starterCodes: Record<string, string>
}

export interface BeltCurriculumSummary {
  id: string
  order: number
  name: string
  title: string
  description: string
  color: string
  totalProblems: number
  problems: SafeProblemSummary[]
}

// Strict identifier allowlist for ?slug= lookups (accepts slugs, UUIDs, prob-* IDs, and underscore IDs;
// blocks PostgREST filter delimiters/operators, colons, dots, slashes, quotes, and whitespace).
const SAFE_PROBLEM_IDENTIFIER_RE = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/

// ─── Helpers ────────────────────────────────────────────────────────────────

function sendJson(
  res: ServerResponse & { status?: (code: number) => { json: (data: unknown) => void }; json?: (data: unknown) => void },
  statusCode: number,
  payload: unknown
) {
  if (typeof res.status === 'function' && typeof res.json === 'function') {
    return res.status(statusCode).json(payload)
  }
  res.statusCode = statusCode
  res.setHeader('Content-Type', 'application/json')
  res.end(JSON.stringify(payload))
}

function parseJsonSafe<T>(val: unknown, fallback: T): T {
  if (!val) return fallback
  if (typeof val === 'string') {
    try {
      return JSON.parse(val) as T
    } catch {
      return fallback
    }
  }
  if (typeof val === 'object') {
    return val as T
  }
  return fallback
}

// ─── Static Fallback Builder (Offline / Network Partition Guard) ───────────

function buildStaticFallback(
  options: {
    beltFilter?: number | string
    difficultyFilter?: string
    langFilter?: string
    slugFilter?: string
    page?: number
    limit?: number
  }
) {
  const { beltFilter, difficultyFilter, langFilter, slugFilter, page = 1, limit = 50 } = options

  // Single question lookup
  if (slugFilter) {
    for (const b of problemsData) {
      const found = b.problems.find(
        (p: any) => p.slug === slugFilter || p.id === slugFilter || (p as any).legacySlug === slugFilter
      )
      if (found) {
        const starter = (found as any).starterCodes || {}
        const langs = Object.keys(starter).length > 0 ? Object.keys(starter) : ['python', 'nodejs', 'cpp', 'java']
        const detail: SafeProblemDetail = {
          id: found.id,
          slug: found.slug,
          title: found.title,
          difficulty: found.difficulty,
          order: found.order,
          beltId: `belt-${b.order}`,
          beltOrder: b.order,
          beltName: b.name,
          beltColor: b.color,
          timeLimitMs: (found as any).timeLimitMs || 2000,
          memoryLimitMb: (found as any).memoryLimitMb || 256,
          supportedLanguages: langs,
          description: found.description || '',
          inputFormat: (found as any).inputFormat || '',
          outputFormat: (found as any).outputFormat || '',
          constraints: (found as any).explanation || '',
          exampleExplanation: (found as any).exampleExplanation || null,
          examples: parseJsonSafe((found as any).examples, []),
          starterCodes: starter,
        }
        return { success: true, fallback: true, data: detail }
      }
    }
    return { success: false, fallback: true, error: 'Question not found' }
  }

  // Belts with problems
  const belts: BeltCurriculumSummary[] = []
  const allProblems: SafeProblemSummary[] = []

  for (const b of problemsData) {
    if (beltFilter !== undefined && beltFilter !== null) {
      if (typeof beltFilter === 'number' && b.order !== beltFilter) continue
      if (typeof beltFilter === 'string' && `belt-${b.order}` !== beltFilter && String(b.order) !== beltFilter) continue
    }

    const beltProblems: SafeProblemSummary[] = []
    for (const p of b.problems) {
      if ((p as any).isActive === false) continue
      if (difficultyFilter && p.difficulty.toLowerCase() !== difficultyFilter.toLowerCase()) continue

      const starter = (p as any).starterCodes || {}
      const langs = Object.keys(starter).length > 0 ? Object.keys(starter) : ['python', 'nodejs', 'cpp', 'java']
      if (langFilter && !langs.includes(langFilter.toLowerCase())) continue

      const summary: SafeProblemSummary = {
        id: p.id,
        slug: p.slug,
        title: p.title,
        difficulty: p.difficulty,
        order: p.order,
        beltId: `belt-${b.order}`,
        beltOrder: b.order,
        beltName: b.name,
        beltColor: b.color,
        timeLimitMs: (p as any).timeLimitMs || 2000,
        memoryLimitMb: (p as any).memoryLimitMb || 256,
        supportedLanguages: langs,
      }
      beltProblems.push(summary)
      allProblems.push(summary)
    }

    belts.push({
      id: `belt-${b.order}`,
      order: b.order,
      name: b.name,
      title: b.title,
      description: b.description,
      color: b.color,
      totalProblems: beltProblems.length,
      problems: beltProblems,
    })
  }

  allProblems.sort((a, b) => {
    if (a.beltOrder !== b.beltOrder) return a.beltOrder - b.beltOrder
    return a.order - b.order
  })

  let paginatedProblems = allProblems
  let totalPages = 1
  if (limit > 0) {
    totalPages = Math.max(1, Math.ceil(allProblems.length / limit))
    const startIdx = (page - 1) * limit
    paginatedProblems = allProblems.slice(startIdx, startIdx + limit)
  }

  return {
    success: true,
    fallback: true,
    version: 'static-fallback',
    total: allProblems.length,
    page,
    limit: limit > 0 ? limit : allProblems.length,
    totalPages,
    belts,
    problems: paginatedProblems,
  }
}

function sendFallbackResponse(
  req: IncomingMessage,
  res: ServerResponse & { status?: (code: number) => { json: (data: unknown) => void }; json?: (data: unknown) => void },
  cacheKey: string,
  options: {
    beltFilter?: number | string
    difficultyFilter?: string
    langFilter?: string
    slugFilter?: string
    page?: number
    limit?: number
  }
) {
  const fallbackPayload = buildStaticFallback(options)
  const etag = `W/"curr-fallback-${Buffer.from(fallbackPayload.version || 'v1').toString('base64')}-${fallbackPayload.total || 0}"`

  const clientEtag = req.headers['if-none-match']
  if (clientEtag && clientEtag === etag) {
    res.statusCode = 304
    res.end()
    return
  }

  res.setHeader('Cache-Control', 'public, s-maxage=60, stale-while-revalidate=300')
  res.setHeader('ETag', etag)

  cacheMap.set(cacheKey, {
    etag,
    version: fallbackPayload.version || 'static-fallback',
    timestamp: Date.now(),
    payload: fallbackPayload,
  })

  return sendJson(res, 200, fallbackPayload)
}

// ─── Student View (?view=student) ────────────────────────────────────────────

/**
 * Sends a cached answer built from the database. `load` returns null when students cannot open the question. `getFallback`
 * supplies the answer for when the database cannot be read, or null to report that.
 */
async function sendStudentAnswer(
  req: IncomingMessage,
  res: ServerResponse,
  cacheKey: string,
  load: () => Promise<Record<string, unknown> | null>,
  getFallback: () => Record<string, unknown> | null
) {
  let entry = cacheMap.get(cacheKey)
  if (!entry || Date.now() - entry.timestamp >= CACHE_TTL_MS) {
    try {
      if (!canReadPracticeDatabase()) throw new Error('no database access configured')
      const answer = await load()
      if (!answer) {
        res.setHeader('Cache-Control', 'no-store')
        return sendJson(res, 404, { success: false, error: 'Question not found' })
      }
      const payload = { success: true, ...answer }
      const hash = createHash('sha1').update(JSON.stringify(payload)).digest('base64url')
      entry = { etag: `W/"student-${hash}"`, version: hash, timestamp: Date.now(), payload }
      cacheMap.set(cacheKey, entry)
    } catch (err: any) {
      // Never cached, so the pages return to the database as soon as it answers again.
      console.warn('[curriculumHandler] Student view cannot use the database:', err?.message || err)
      res.setHeader('Cache-Control', 'no-store')
      const fallback = getFallback()
      if (!fallback) return sendJson(res, 503, { success: false, error: 'Questions are temporarily unavailable' })
      return sendJson(res, 200, { success: true, fallback: true, ...fallback })
    }
  }

  res.setHeader('Cache-Control', 'public, s-maxage=60, stale-while-revalidate=60')
  res.setHeader('ETag', entry.etag)
  if (req.headers['if-none-match'] === entry.etag) {
    res.statusCode = 304
    res.end()
    return
  }
  return sendJson(res, 200, entry.payload)
}

/** The questions the Practice pages show: the whole catalogue, or one question with its visible tests. */
function sendStudentView(req: IncomingMessage, res: ServerResponse, slug: string | null) {
  return sendStudentAnswer(
    req,
    res,
    `student:${slug || 'all'}`,
    async () => {
      const data = slug ? await getStudentProblem(slug) : await getStudentCatalog()
      return data && { data }
    },
    () => {
      if (!slug) return { data: getBuiltInCatalog() }
      const builtIn = findBuiltInProblem(slug)
      return builtIn && { data: toBuiltInDetail(builtIn) }
    }
  )
}

/** The stored Learn questions, or one of them. The pages contain the built-in ones, so nothing is sent for those. */
function sendLearnView(req: IncomingMessage, res: ServerResponse, topic: string, slug: string | null) {
  return sendStudentAnswer(
    req,
    res,
    slug ? `learn:${topic}:${slug}` : 'learn:all',
    async () => {
      if (!slug) return { data: await getStudentLearnCatalog() }
      const question = await getStudentLearnQuestion(topic, slug)
      return question === 'built-in' ? { builtIn: true, data: null } : question && { data: question }
    },
    () => null
  )
}

// ─── Main Request Handler ───────────────────────────────────────────────────

export default async function handler(
  req: IncomingMessage & { query?: Record<string, string | string[]> },
  res: ServerResponse & { status?: (code: number) => { json: (data: unknown) => void }; json?: (data: unknown) => void }
) {
  // CORS configuration
  applyCors(req, res, {
    methods: 'GET, OPTIONS',
    headers: 'Content-Type, Authorization, If-None-Match, X-Kalvi-Client-Version',
  })

  if (req.method === 'OPTIONS') {
    res.statusCode = 204
    res.end()
    return
  }

  if (req.method !== 'GET') {
    return sendJson(res, 405, {
      success: false,
      error: 'Method Not Allowed. Curriculum API supports GET requests only.',
      message: 'Method Not Allowed.',
    })
  }

  // Parse URL & Query params
  const parsedUrl = new URL(req.url || '/', 'http://localhost')
  const beltParam = parsedUrl.searchParams.get('belt')
  const difficultyParam = parsedUrl.searchParams.get('difficulty')
  const langParam = parsedUrl.searchParams.get('lang') || parsedUrl.searchParams.get('language')
  const hasSlugParam = parsedUrl.searchParams.has('slug')
  const rawSlugParam = hasSlugParam ? (parsedUrl.searchParams.get('slug') || '').trim() : ''

  // Validate slug/ID BEFORE cache lookup, database queries, or static fallback
  if (hasSlugParam && !SAFE_PROBLEM_IDENTIFIER_RE.test(rawSlugParam)) {
    res.setHeader('Cache-Control', 'no-store')
    return sendJson(res, 400, {
      success: false,
      error: 'Invalid problem slug or identifier format.',
    })
  }

  const slugParam = hasSlugParam ? rawSlugParam : null
  const view = parsedUrl.searchParams.get('view')
  if (view === 'student') return sendStudentView(req, res, slugParam)
  if (view === 'learn') {
    const topic = findLearnTopic(parsedUrl.searchParams.get('topic'))
    if (slugParam && !topic) return sendJson(res, 404, { success: false, error: 'Question not found' })
    return sendLearnView(req, res, topic?.slug || '', slugParam)
  }

  const pageParam = parseInt(parsedUrl.searchParams.get('page') || '1', 10)
  const limitParam = parsedUrl.searchParams.get('limit')
  const limit = limitParam === 'all' ? 0 : parseInt(limitParam || '50', 10)
  const page = isNaN(pageParam) || pageParam < 1 ? 1 : pageParam

  const cacheKey = `${beltParam || 'all'}:${difficultyParam || 'all'}:${langParam || 'all'}:${slugParam || 'all'}:${page}:${limit}`

  // Check In-Memory Cache
  const cached = cacheMap.get(cacheKey)
  if (cached && Date.now() - cached.timestamp < CACHE_TTL_MS) {
    const clientEtag = req.headers['if-none-match']
    if (clientEtag && clientEtag === cached.etag) {
      res.statusCode = 304
      res.end()
      return
    }

    res.setHeader('Cache-Control', 'public, s-maxage=60, stale-while-revalidate=300')
    res.setHeader('ETag', cached.etag)
    return sendJson(res, 200, cached.payload)
  }

  try {
    // 1. Fetch Belts
    const { data: dbBelts, error: beltErr } = await supabaseServer
      .from('Belt')
      .select('id, order, name, title, description, color')
      .order('order', { ascending: true })

    if (beltErr) {
      console.warn('[curriculumHandler] Failed to query Belt table:', beltErr.message)
      return sendFallbackResponse(req, res, cacheKey, {
        beltFilter: beltParam ? (isNaN(parseInt(beltParam, 10)) ? beltParam : parseInt(beltParam, 10)) : undefined,
        difficultyFilter: difficultyParam || undefined,
        langFilter: langParam || undefined,
        slugFilter: slugParam || undefined,
        page,
        limit,
      })
    }

    const beltMap = new Map<string, { id: string; order: number; name: string; title: string; description: string; color: string }>()
    for (const b of dbBelts || []) {
      beltMap.set(b.id, b)
      beltMap.set(`belt-${b.order}`, b)
      beltMap.set(String(b.order), b)
    }

    // 2. Single Problem Detail (slug-first, ID-fallback using separate parameterized .eq() queries)
    if (slugParam) {
      const querySingleProblem = (column: 'slug' | 'id', value: string) => {
        let q = supabaseServer
          .from('Problem')
          .select(
            'id, slug, title, difficulty, order, beltId, learningUnitId, description, inputFormat, outputFormat, explanation, exampleExplanation, examples, starterCodes, timeLimitMs, memoryLimitMb, status, approvalStatus, isActive, updatedAt'
          )
          .eq(column, value)
          .eq('isActive', true)
          .is('learningUnitId', null)
          .not('beltId', 'is', null)
          .or('status.eq.PUBLISHED,status.is.null')
          .or('approvalStatus.eq.APPROVED,approvalStatus.is.null')

        if (difficultyParam) {
          q = q.ilike('difficulty', difficultyParam)
        }

        return q.limit(1).maybeSingle()
      }

      const { data: bySlug, error: slugErr } = await querySingleProblem('slug', slugParam)
      if (slugErr) {
        console.warn('[curriculumHandler] Failed to query Problem by slug:', slugErr.message)
        return sendFallbackResponse(req, res, cacheKey, {
          beltFilter: beltParam ? (isNaN(parseInt(beltParam, 10)) ? beltParam : parseInt(beltParam, 10)) : undefined,
          difficultyFilter: difficultyParam || undefined,
          langFilter: langParam || undefined,
          slugFilter: slugParam,
          page,
          limit,
        })
      }

      let p: any = bySlug
      if (!p) {
        const { data: byId, error: idErr } = await querySingleProblem('id', slugParam)
        if (idErr) {
          console.warn('[curriculumHandler] Failed to query Problem by id:', idErr.message)
          return sendFallbackResponse(req, res, cacheKey, {
            beltFilter: beltParam ? (isNaN(parseInt(beltParam, 10)) ? beltParam : parseInt(beltParam, 10)) : undefined,
            difficultyFilter: difficultyParam || undefined,
            langFilter: langParam || undefined,
            slugFilter: slugParam,
            page,
            limit,
          })
        }
        p = byId
      }

      if (!p || p.learningUnitId || !p.beltId) {
        return sendJson(res, 404, {
          success: false,
          error: `Question not found for identifier "${slugParam}"`,
        })
      }

      const belt = beltMap.get(p.beltId) || beltMap.get(`belt-${p.beltId}`) || null
      if (!belt) {
        return sendJson(res, 404, {
          success: false,
          error: `Question not found for identifier "${slugParam}"`,
        })
      }

      // Check normalized ProblemExample table first, falling back to JSON
      let examples: Array<{ displayOrder: number; input: string; expectedOutput: string; explanation?: string | null }> = []
      const { data: peData } = await supabaseServer
        .from('ProblemExample')
        .select('displayOrder, input, expectedOutput, explanation')
        .eq('problemId', p.id)
        .order('displayOrder', { ascending: true })

      if (peData && peData.length > 0) {
        examples = peData.map((e: any) => ({
          displayOrder: e.displayOrder,
          input: e.input,
          expectedOutput: e.expectedOutput,
          explanation: e.explanation || null,
        }))
      } else {
        examples = parseJsonSafe(p.examples, [])
      }

      // Check normalized ProblemStarterCode table first, falling back to JSON
      let starterCodes: Record<string, string> = {}
      const { data: pscData } = await supabaseServer
        .from('ProblemStarterCode')
        .select('language, code')
        .eq('problemId', p.id)

      if (pscData && pscData.length > 0) {
        for (const sc of pscData) {
          starterCodes[sc.language.toLowerCase()] = sc.code
        }
      } else {
        starterCodes = parseJsonSafe(p.starterCodes, {})
      }

      const supportedLanguages = Object.keys(starterCodes).length > 0
        ? Object.keys(starterCodes)
        : ['python', 'nodejs', 'cpp', 'java']

      const detailPayload: SafeProblemDetail = {
        id: p.id,
        slug: p.slug,
        title: p.title,
        difficulty: p.difficulty,
        order: p.order,
        beltId: belt.id,
        beltOrder: belt.order,
        beltName: belt.name,
        beltColor: belt.color,
        timeLimitMs: p.timeLimitMs || 2000,
        memoryLimitMb: p.memoryLimitMb || 256,
        supportedLanguages,
        description: p.description || '',
        inputFormat: p.inputFormat || '',
        outputFormat: p.outputFormat || '',
        constraints: p.explanation || '',
        exampleExplanation: p.exampleExplanation || null,
        examples,
        starterCodes,
      }

      const etag = `W/"prob-${Buffer.from(p.updatedAt || 'v1').toString('base64')}"`
      res.setHeader('Cache-Control', 'public, s-maxage=60, stale-while-revalidate=300')
      res.setHeader('ETag', etag)

      const responseBody = {
        success: true,
        data: detailPayload,
      }

      cacheMap.set(cacheKey, {
        etag,
        version: p.updatedAt || new Date().toISOString(),
        timestamp: Date.now(),
        payload: responseBody,
      })

      return sendJson(res, 200, responseBody)
    }

    // 3. Fetch Published & Approved Practice Problems for Catalog & Belts List
    let query = supabaseServer
      .from('Problem')
      .select(
        'id, slug, title, difficulty, order, beltId, learningUnitId, description, inputFormat, outputFormat, explanation, exampleExplanation, examples, starterCodes, timeLimitMs, memoryLimitMb, status, approvalStatus, isActive, updatedAt'
      )
      .eq('isActive', true)
      .is('learningUnitId', null)
      .not('beltId', 'is', null)
      .or('status.eq.PUBLISHED,status.is.null')
      .or('approvalStatus.eq.APPROVED,approvalStatus.is.null')
      .order('order', { ascending: true })

    if (difficultyParam) {
      query = query.ilike('difficulty', difficultyParam)
    }

    const { data: dbProblems, error: probErr } = await query

    if (probErr) {
      console.warn('[curriculumHandler] Failed to query Problem table:', probErr.message)
      return sendFallbackResponse(req, res, cacheKey, {
        beltFilter: beltParam ? (isNaN(parseInt(beltParam, 10)) ? beltParam : parseInt(beltParam, 10)) : undefined,
        difficultyFilter: difficultyParam || undefined,
        langFilter: langParam || undefined,
        page,
        limit,
      })
    }

    // 4. Process Catalog & Belts List
    const filteredProblems: SafeProblemSummary[] = []
    const problemsByBeltId = new Map<string, SafeProblemSummary[]>()

    let maxUpdatedAt = '2026-01-01T00:00:00.000Z'

    for (const p of dbProblems || []) {
      // Defense-in-depth: strictly exclude LU-linked, beltless, or unmapped-belt rows from Practice
      if (p.learningUnitId || !p.beltId) continue
      const belt = beltMap.get(p.beltId) || beltMap.get(`belt-${p.beltId}`) || null
      if (!belt) continue
      const bOrder = belt.order
      const bId = belt.id
      const bName = belt.name
      const bColor = belt.color

      // Filter by belt if requested
      if (beltParam) {
        const matchesOrder = !isNaN(parseInt(beltParam, 10)) && bOrder === parseInt(beltParam, 10)
        const matchesId = beltParam === bId || beltParam === `belt-${bOrder}`
        if (!matchesOrder && !matchesId) continue
      }

      // Starter code languages
      const starterCodes = parseJsonSafe<Record<string, string>>(p.starterCodes, {})
      const supportedLanguages = Object.keys(starterCodes).length > 0
        ? Object.keys(starterCodes)
        : ['python', 'nodejs', 'cpp', 'java']

      // Filter by language if requested
      if (langParam && !supportedLanguages.includes(langParam.toLowerCase())) {
        continue
      }

      if (p.updatedAt && p.updatedAt > maxUpdatedAt) {
        maxUpdatedAt = p.updatedAt
      }

      const summary: SafeProblemSummary = {
        id: p.id,
        slug: p.slug,
        title: p.title,
        difficulty: p.difficulty,
        order: p.order,
        beltId: bId,
        beltOrder: bOrder,
        beltName: bName,
        beltColor: bColor,
        timeLimitMs: p.timeLimitMs || 2000,
        memoryLimitMb: p.memoryLimitMb || 256,
        supportedLanguages,
      }

      filteredProblems.push(summary)

      const existingBeltList = problemsByBeltId.get(bId) || []
      existingBeltList.push(summary)
      problemsByBeltId.set(bId, existingBeltList)
    }

    // Sort problems by beltOrder ASC, then by problem.order ASC
    filteredProblems.sort((a, b) => {
      if (a.beltOrder !== b.beltOrder) return a.beltOrder - b.beltOrder
      return a.order - b.order
    })

    // Construct Belt Summaries
    const belts: BeltCurriculumSummary[] = []
    for (const b of dbBelts || []) {
      if (beltParam) {
        const matchesOrder = !isNaN(parseInt(beltParam, 10)) && b.order === parseInt(beltParam, 10)
        const matchesId = beltParam === b.id || beltParam === `belt-${b.order}`
        if (!matchesOrder && !matchesId) continue
      }

      const bProblems = problemsByBeltId.get(b.id) || problemsByBeltId.get(`belt-${b.order}`) || []
      bProblems.sort((a, b) => a.order - b.order)

      belts.push({
        id: b.id,
        order: b.order,
        name: b.name,
        title: b.title,
        description: b.description || '',
        color: b.color || '#10B981',
        totalProblems: bProblems.length,
        problems: bProblems,
      })
    }

    belts.sort((a, b) => a.order - b.order)

    // Handle Pagination
    let paginatedProblems = filteredProblems
    let totalPages = 1
    if (limit > 0) {
      totalPages = Math.max(1, Math.ceil(filteredProblems.length / limit))
      const startIndex = (page - 1) * limit
      paginatedProblems = filteredProblems.slice(startIndex, startIndex + limit)
    }

    const etag = `W/"curr-${Buffer.from(maxUpdatedAt).toString('base64')}-${filteredProblems.length}"`

    // Client ETag Match
    const clientEtag = req.headers['if-none-match']
    if (clientEtag && clientEtag === etag) {
      res.statusCode = 304
      res.end()
      return
    }

    res.setHeader('Cache-Control', 'public, s-maxage=60, stale-while-revalidate=300')
    res.setHeader('ETag', etag)

    const responseBody = {
      success: true,
      version: maxUpdatedAt,
      total: filteredProblems.length,
      page,
      limit: limit > 0 ? limit : filteredProblems.length,
      totalPages,
      belts,
      problems: paginatedProblems,
    }

    cacheMap.set(cacheKey, {
      etag,
      version: maxUpdatedAt,
      timestamp: Date.now(),
      payload: responseBody,
    })

    return sendJson(res, 200, responseBody)
  } catch (err: any) {
    console.error('[curriculumHandler] Unexpected error:', err)
    return sendFallbackResponse(req, res, cacheKey, {
      beltFilter: beltParam ? (isNaN(parseInt(beltParam, 10)) ? beltParam : parseInt(beltParam, 10)) : undefined,
      difficultyFilter: difficultyParam || undefined,
      langFilter: langParam || undefined,
      slugFilter: slugParam || undefined,
      page,
      limit,
    })
  }
}
