import { isPracticeArchiveEnabled } from '@/lib/featureFlags'

/**
 * Totals of the shipped Practice problems, for pages that should not load the question bank just to show a number.
 * Admin changes are not included.
 * Checked against the real data by scripts/test-admin-learn-coding-sync.ts.
 */
export const PRACTICE_BELT_COUNT = 10

export const getPracticeProblemCount = () => (isPracticeArchiveEnabled() ? 58 : 500)
