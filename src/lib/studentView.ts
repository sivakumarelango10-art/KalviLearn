const TIMEOUT_MS = 5_000

/** Asks the server for what students see. Null means no usable answer: offline, too slow, or not JSON. */
export async function fetchStudentView(query: string): Promise<{ status: number; body: any } | null> {
  if (typeof window === 'undefined') return null
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS)
  try {
    const res = await fetch(`/api/curriculum/practice?view=${query}`, { signal: controller.signal })
    return { status: res.status, body: await res.json() }
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}
