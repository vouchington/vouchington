import { SequentialBoundaries, type SequentialProps } from '@/components/sequential-boundaries'
import { getCurrentUser } from '@/lib/auth/get-current-user'

/**
 * Wraps RSC children in nested Suspense boundaries for sequential, jank-free loading.
 *
 * - Without a session there are no boundaries, so the response waits for every child.
 * - The fallback is shown while the outermost (first) child is loading.
 * - If the first child has already resolved, no fallback is shown — even if later
 *   children are still loading. This is intentional: it prevents mid-page pop-in.
 * - Children always appear in order; a later child cannot render before an earlier one.
 */
export async function SequentialSuspense(props: SequentialProps) {
  if (!(await getCurrentUser())) return props.children
  return <SequentialBoundaries {...props} />
}
