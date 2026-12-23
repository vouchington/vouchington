import type { ReactNode } from 'react'
import { AsideSkeleton } from './aside-skeleton'
import { SequentialSuspense } from '@/components/sequential-suspense'

interface Props {
  children: ReactNode
  /** Optional sections can resolve to nothing. Avoid a placeholder that collapses. */
  showSkeleton?: boolean
}

/**
 * Wraps RSC aside children in nested Suspense boundaries for sequential loading.
 * Without a session there is no boundary or skeleton: the response waits for every aside.
 * For a signed-in viewer:
 *
 * - The first loading RSC aside shows a skeleton fallback, unless `showSkeleton` is false.
 * - All subsequent loading asides render nothing (fallback={null}).
 * - Asides resolve in order: later asides cannot appear before earlier ones.
 *
 * This avoids layout jank by ensuring at most one skeleton is visible at a time.
 */
export function SequentialAsideSuspense({ children, showSkeleton = true }: Props) {
  return (
    <SequentialSuspense fallback={showSkeleton ? <AsideSkeleton /> : null}>
      {children}
    </SequentialSuspense>
  )
}
