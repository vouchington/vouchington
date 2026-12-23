import * as Sentry from '@sentry/nextjs'
import { ApiError } from '@vouchington/api-client'
import { unstable_rethrow } from 'next/navigation'

/**
 * For a section a page can do without: a failed read is reported here and the caller gets `null`,
 * so the failure never reaches the route. `renderOptionalSection` (stream-section) adds the
 * signed-in error UI.
 */
export async function readOptionalSection<T>(request: Promise<T>, context: string) {
  try {
    return await request
  } catch (err) {
    // An API 401, 403 or 404 carries Next's notFound digest: it is a failed read, not a signal.
    if (!(err instanceof ApiError)) unstable_rethrow(err)
    Sentry.captureException(err, { tags: { context } })
    return null
  }
}
