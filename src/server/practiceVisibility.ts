import { isPracticeArchiveEnabled } from '../lib/featureFlags'

/**
 * Whether students can open this database question, and may therefore run code against it. Used by both the judge and the
 * student pages, so a question is never listed without being runnable.
 * Archived duplicates (status ARCHIVED with a canonical question) stay on the Practice pages until the practice archive
 * is switched on. Questions an admin took offline (DRAFT, PENDING_REVIEW, ARCHIVED without a canonical one) are closed.
 */
export function isOpenToStudents(
  problem: { isActive?: boolean; status?: string | null; canonicalProblemId?: string | null },
  isBuiltIn: boolean
): boolean {
  if (problem.isActive !== false && (!problem.status || problem.status === 'PUBLISHED')) return true
  const isArchivedDuplicate =
    Boolean(problem.canonicalProblemId) && (!problem.status || problem.status === 'ARCHIVED' || problem.status === 'PUBLISHED')
  return isArchivedDuplicate && !isPracticeArchiveEnabled() && isBuiltIn
}
