import { useLayoutEffect, useRef } from 'react'

interface PendingRequest {
  cursor: string | null
  blocking: boolean
  reobserve?: () => void
}

export function useInfiniteScrollRequest(resetKey: unknown, loadingMore: boolean) {
  const pendingRequest = useRef<PendingRequest | null>(null)
  const attemptedCursor = useRef<string | null>(null)

  useLayoutEffect(() => {
    pendingRequest.current = null
    attemptedCursor.current = null
  }, [resetKey])

  // refreshLoadedPages can discard a load without changing the query or cursor.
  // Release it immediately, but let an already settled promise record its cursor
  // if React committed loadingMore=false before its completion handler ran.
  useLayoutEffect(() => {
    const request = pendingRequest.current
    if (loadingMore || !request) return
    request.blocking = false
    queueMicrotask(() => {
      if (pendingRequest.current !== request) return
      pendingRequest.current = null
      attemptedCursor.current = null
    })
  }, [loadingMore])

  function start(cursor: string | null, retry: boolean, load: () => Promise<void | boolean>) {
    if (loadingMore || pendingRequest.current?.blocking) return
    if (attemptedCursor.current === cursor && !retry) return

    const request: PendingRequest = { cursor, blocking: true }
    pendingRequest.current = request
    function finish(started: boolean | void) {
      if (pendingRequest.current !== request) return
      // A false result means the caller declined the load. Keep this cursor eligible.
      if (started !== false) attemptedCursor.current = cursor
      pendingRequest.current = null
      request.reobserve?.()
    }

    void load().then(finish, (err: unknown) => {
      console.error(err)
      finish(true)
    })
  }

  return { pendingRequest, start }
}
