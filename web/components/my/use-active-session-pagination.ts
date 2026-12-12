import { useState } from 'react'
import { usePaginatedList } from '@/hooks/use-paginated-list'
import { getAuthSessions } from '@/lib/api/client'
import type { ListResponse } from '@/types/api-responses'
import type { AuthSession } from '@/types/my'

export function useActiveSessionPagination(initialData: ListResponse<AuthSession>) {
  const pagination = usePaginatedList(
    initialData,
    '/api/v1/auth/sessions',
    {},
    {
      loadPage: after => getAuthSessions({ after }),
    },
  )
  const [revokedIds, setRevokedIds] = useState<ReadonlySet<string>>(() => new Set())
  const sessions: AuthSession[] = []
  for (const page of pagination.pages) {
    for (const session of page.results) {
      if (!revokedIds.has(session.id)) sessions.push(session)
    }
  }
  return {
    pagination,
    sessions,
    removeSession: (sessionId: string) =>
      setRevokedIds(previous => new Set(previous).add(sessionId)),
  }
}
