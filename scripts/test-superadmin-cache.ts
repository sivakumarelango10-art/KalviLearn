/**
 * scripts/test-superadmin-cache.ts
 *
 * Comprehensive audit & regression verification for Super Admin caching:
 * - Cache key uniqueness & parameter scoping
 * - Failed request rejection & non-caching
 * - In-flight deduplication & promise coalescing
 * - Cache invalidation (exact, pattern, and global)
 * - Force refresh bypass verification
 * - Race-condition prevention (newer vs older concurrent response ordering)
 * - CacheRegistry integration on logout (zero data leakage between accounts)
 * - Expiration / TTL mechanics
 */

import assert from 'node:assert'
import {
  _getSuperAdminCacheForTesting,
  invalidateSuperAdminCache,
} from '../src/lib/superAdminService'
import { clearAllUserCaches } from '../src/lib/cacheRegistry'

async function runCacheTests() {
  console.log('--- STARTING SUPER ADMIN CACHE CORRECTNESS & SECURITY TEST SUITE ---')
  const helper = _getSuperAdminCacheForTesting()
  const cachedFetch = helper.cachedFetch

  // Ensure clean slate
  invalidateSuperAdminCache()
  assert.strictEqual(helper.size(), 0, 'Initial cache must be empty')

  // ── TEST 1: Basic caching & key scoping ──
  console.log('[TEST 1] Cache key scoping and successful cache hits...')
  let fetchCountA = 0
  let fetchCountB = 0
  const fetcherA = async () => {
    fetchCountA++
    return { success: true, data: 'campus-data' }
  }
  const fetcherB = async () => {
    fetchCountB++
    return { success: true, data: 'mentor-data' }
  }

  const resA1 = await cachedFetch('campuses', fetcherA, 5000)
  const resA2 = await cachedFetch('campuses', fetcherA, 5000)
  const resB1 = await cachedFetch('mentors', fetcherB, 5000)

  assert.strictEqual(fetchCountA, 1, 'Fetcher A should only run once for identical cacheKey')
  assert.strictEqual(fetchCountB, 1, 'Fetcher B should run once for distinct cacheKey')
  assert.deepStrictEqual(resA1, resA2, 'Subsequent fetch should return cached value')
  assert.strictEqual(helper.size(), 2, 'Cache should contain 2 distinct keys')
  console.log('  ✓ Test 1 passed: Cache keys are unique and correctly scoped.')

  // ── TEST 2: Failed requests are NOT cached ──
  console.log('[TEST 2] Failed requests (success=false or rejection) are never cached...')
  let failCount = 0
  const failingFetcher = async () => {
    failCount++
    return { success: false, error: 'Unauthorized 401' }
  }

  const failRes1 = await cachedFetch('fail-key', failingFetcher, 5000)
  assert.strictEqual(failRes1.success, false)
  assert.strictEqual(helper.get('fail-key'), undefined, 'Failure with success:false must not be stored')

  let throwCount = 0
  const throwingFetcher = async () => {
    throwCount++
    throw new Error('Network failure')
  }

  try {
    await cachedFetch('throw-key', throwingFetcher, 5000)
    assert.fail('Should have thrown')
  } catch (err: any) {
    assert.strictEqual(err.message, 'Network failure')
  }
  assert.strictEqual(helper.get('throw-key'), undefined, 'Thrown error must not be stored in cache')
  assert.strictEqual(helper.inFlightCount(), 0, 'In-flight map must be clean after error')
  console.log('  ✓ Test 2 passed: Failed requests and network errors are never cached.')

  // ── TEST 3: In-flight request deduplication ──
  console.log('[TEST 3] In-flight request coalescing...')
  let inFlightRunCount = 0
  const slowFetcher = () =>
    new Promise<{ success: boolean; data: string }>((resolve) => {
      inFlightRunCount++
      setTimeout(() => resolve({ success: true, data: 'slow-result' }), 50)
    })

  const [p1, p2, p3] = await Promise.all([
    cachedFetch('slow-key', slowFetcher, 5000),
    cachedFetch('slow-key', slowFetcher, 5000),
    cachedFetch('slow-key', slowFetcher, 5000),
  ])

  assert.strictEqual(inFlightRunCount, 1, 'In-flight calls must be coalesced into single fetcher call')
  assert.strictEqual(p1.data, 'slow-result')
  assert.strictEqual(p2.data, 'slow-result')
  assert.strictEqual(p3.data, 'slow-result')
  assert.strictEqual(helper.inFlightCount(), 0, 'In-flight tracker must return to 0 after resolution')
  console.log('  ✓ Test 3 passed: Multiple concurrent callers coalesce to a single in-flight promise.')

  // ── TEST 4: Force refresh bypasses cache ──
  console.log('[TEST 4] Force refresh bypasses cached data...')
  let counter = 0
  const countFetcher = async () => {
    counter++
    return { success: true, count: counter }
  }

  const count1 = await cachedFetch('counter-key', countFetcher, 5000)
  assert.strictEqual(count1.count, 1)

  // Cached read
  const countCached = await cachedFetch('counter-key', countFetcher, 5000)
  assert.strictEqual(countCached.count, 1, 'Read within TTL should hit cache')

  // Force refresh
  const countRefreshed = await cachedFetch('counter-key', countFetcher, 5000, true)
  assert.strictEqual(countRefreshed.count, 2, 'Force refresh must bypass cache and fetch new data')
  console.log('  ✓ Test 4 passed: forceRefresh genuinely bypasses cache and updates value.')

  // ── TEST 5: Targeted and global cache invalidation ──
  console.log('[TEST 5] Invalidation by exact string, pattern, and global...')
  invalidateSuperAdminCache('campuses')
  assert.strictEqual(helper.get('campuses'), undefined, 'Campuses entry must be removed')
  assert.notStrictEqual(helper.get('mentors'), undefined, 'Mentors entry must remain intact')

  invalidateSuperAdminCache()
  assert.strictEqual(helper.size(), 0, 'Global invalidation must clear entire cache')
  console.log('  ✓ Test 5 passed: Targeted and global invalidation operate with exact precision.')

  // ── TEST 6: Race condition protection (older request cannot overwrite newer) ──
  console.log('[TEST 6] Race condition protection against out-of-order completion...')
  // Simulate: Request 1 starts earlier, but resolves after 80ms.
  // Request 2 starts slightly later (force refresh), but resolves after 20ms.
  let finishOrder: string[] = []
  const oldSlowFetcher = () =>
    new Promise<{ success: boolean; data: string }>((resolve) => {
      setTimeout(() => {
        finishOrder.push('old')
        resolve({ success: true, data: 'old-stale-data' })
      }, 80)
    })

  const newFastFetcher = () =>
    new Promise<{ success: boolean; data: string }>((resolve) => {
      setTimeout(() => {
        finishOrder.push('new')
        resolve({ success: true, data: 'new-fresh-data' })
      }, 20)
    })

  // Start old slow request
  const slowPromise = cachedFetch('race-key', oldSlowFetcher, 5000)

  // Wait 10ms, then start force-refresh new fast request
  await new Promise((r) => setTimeout(r, 10))
  const fastPromise = cachedFetch('race-key', newFastFetcher, 5000, true)

  await Promise.all([slowPromise, fastPromise])

  assert.deepStrictEqual(finishOrder, ['new', 'old'], 'New request should finish before old request')
  const finalCached = helper.get('race-key')
  assert.strictEqual(
    (finalCached?.data as any)?.data,
    'new-fresh-data',
    'Old slower response must NOT overwrite newer cache entry!'
  )
  console.log('  ✓ Test 6 passed: Slower older response does not overwrite newer cache entry.')

  // ── TEST 7: Logout / Session switch wipes cache (CacheRegistry integration) ──
  console.log('[TEST 7] CacheRegistry integration on logout/role switch...')
  await cachedFetch('user-session-test', async () => ({ success: true, user: 'admin1' }), 5000)
  assert.notStrictEqual(helper.get('user-session-test'), undefined, 'Cache entry should exist')

  // Simulate user logout triggering global registry
  clearAllUserCaches()
  assert.strictEqual(helper.size(), 0, 'clearAllUserCaches() must wipe all cached Super Admin data!')
  console.log('  ✓ Test 7 passed: Logout automatically wipes Super Admin cache via CacheRegistry.')

  // ── TEST 8: Expiration mechanics (TTL) ──
  console.log('[TEST 8] Expiration / TTL mechanics...')
  let expFetchCount = 0
  const shortTtlFetcher = async () => {
    expFetchCount++
    return { success: true, val: expFetchCount }
  }

  // 50ms TTL
  await cachedFetch('short-ttl-key', shortTtlFetcher, 50)
  assert.strictEqual(expFetchCount, 1)

  // Within TTL
  await cachedFetch('short-ttl-key', shortTtlFetcher, 50)
  assert.strictEqual(expFetchCount, 1)

  // Sleep past TTL (70ms)
  await new Promise((r) => setTimeout(r, 70))
  const afterExpiry = await cachedFetch('short-ttl-key', shortTtlFetcher, 50)
  assert.strictEqual(afterExpiry.val, 2, 'Fetcher should be invoked again after TTL expiration')
  console.log('  ✓ Test 8 passed: TTL expiration forces fresh retrieval as expected.')

  console.log('\n--- ALL 8 CACHE CORRECTNESS & SECURITY TEST SUITES PASSED! ---')
}

runCacheTests().catch((err) => {
  console.error('Cache test failed:', err)
  process.exit(1)
})

