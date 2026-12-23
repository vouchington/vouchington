import { Suspense, type ReactNode } from 'react'
import { getCurrentUser } from '@/lib/auth/get-current-user'

interface SessionSuspenseProps {
  children: ReactNode
  fallback?: ReactNode
}

/**
 * The boundary for a server section: it streams behind `fallback` for a signed-in viewer only.
 * Without a session the children render in place, so the response waits for them and its status
 * can still be a redirect or 404.
 */
export async function SessionSuspense({ children, fallback = null }: SessionSuspenseProps) {
  if (!(await getCurrentUser())) return children
  return <Suspense fallback={fallback}>{children}</Suspense>
}
