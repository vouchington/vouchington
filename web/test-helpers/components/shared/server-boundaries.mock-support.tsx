import type { ReactNode } from 'react'
import { vi } from 'vitest'

// React Testing Library cannot render async Server Components. Import this from a test that renders
// a server tree: it keeps the boundaries a signed-in viewer gets, without the session check.
// The session gate itself is covered by session-suspense.test.tsx and sequential-suspense.test.tsx.
vi.mock(import('@/components/shared/session-suspense'), async () => {
  const { Suspense } = await import('react')
  return {
    SessionSuspense: (({ children, fallback }: { children: ReactNode; fallback?: ReactNode }) => (
      <Suspense fallback={fallback}>{children}</Suspense>
    )) as unknown as typeof import('@/components/shared/session-suspense').SessionSuspense,
  }
})

vi.mock(import('@/components/sequential-suspense'), async importOriginal => {
  const actual = await importOriginal()
  return {
    ...actual,
    SequentialSuspense: actual.SequentialBoundaries as unknown as typeof actual.SequentialSuspense,
  }
})
