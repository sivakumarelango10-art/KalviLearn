import { isPracticeArchiveEnabled } from '@/lib/featureFlags'

/**
 * Practice totals for pages that only need the numbers and should not load the question bank.
 * Checked against the real data by scripts/test-admin-learn-coding-sync.ts.
 */
export const PRACTICE_BELT_COUNT = 10

export const getPracticeProblemCount = () => (isPracticeArchiveEnabled() ? 58 : 500)
