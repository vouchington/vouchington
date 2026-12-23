import { Suspense, type ReactNode } from 'react'
import { vi } from 'vitest'
import { SequentialBoundaries } from '@/components/sequential-boundaries'

// React Testing Library cannot render async Server Components. Import this from a test that renders
// a server tree: it keeps the boundaries a signed-in viewer gets, without the session check.
// The session gate itself is covered by session-suspense.mock.test.tsx and
// sequential-suspense.mock.test.tsx.
vi.mock(import('@/components/shared/session-suspense'), () => {
  return {
    SessionSuspense: (({ children, fallback }: { children: ReactNode; fallback?: ReactNode }) => (
      <Suspense fallback={fallback}>{children}</Suspense>
    )) as unknown as typeof import('@/components/shared/session-suspense').SessionSuspense,
  }
})

vi.mock(import('@/components/sequential-suspense'), () => {
  return {
    SequentialSuspense:
      SequentialBoundaries as unknown as typeof import('@/components/sequential-suspense').SequentialSuspense,
  }
})
