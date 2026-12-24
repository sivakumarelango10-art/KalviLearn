import type { IncomingMessage, ServerResponse } from 'http'
import { applyCors } from './httpSecurity'
import { loadPracticeOverlay } from './practiceContent'

/**
 * GET /api/practice: what admins have changed in Practice, for the student pages to layer on the shipped problems.
 * Public like the shipped problems themselves (they are static files). Hidden test data is never included.
 */
export default async function handler(req: IncomingMessage, res: ServerResponse) {
  const sendJson = (statusCode: number, data: unknown) => {
    res.statusCode = statusCode
    res.setHeader('Content-Type', 'application/json')
    res.setHeader('Cache-Control', 'no-store')
    res.end(JSON.stringify(data))
  }

  applyCors(req, res, { methods: 'GET, OPTIONS', headers: 'Content-Type' })
  if (req.method === 'OPTIONS') {
    res.statusCode = 204
    res.end()
    return
  }
  if (req.method !== 'GET') return sendJson(405, { success: false, message: 'Method Not Allowed. Use GET.' })

  try {
    return sendJson(200, { success: true, data: await loadPracticeOverlay() })
  } catch (err) {
    console.error('[api/practice] load failed:', err instanceof Error ? err.message : err)
    return sendJson(503, { success: false, message: 'Practice updates are unavailable right now.' })
  }
}
