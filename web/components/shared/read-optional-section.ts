import * as Sentry from '@sentry/nextjs'
import { ApiError } from '@vouchington/api-client'
import { unstable_rethrow } from 'next/navigation'
import { getCurrentUser } from '@/lib/auth/get-current-user'

/**
 * For a section a signed-out page can do without: its response has no boundary around it, so a
 * failed read is reported and the section gets `null`. A signed-in viewer's failure is thrown on
 * to the section's error UI, or to the route's where it has none.
 */
export async function readOptionalSection<T>(request: Promise<T>, context: string) {
  try {
    return await request
  } catch (err) {
    // An API 401, 403 or 404 carries Next's notFound digest: it is a failed read, not a signal.
    if (!(err instanceof ApiError)) unstable_rethrow(err)
    if (await getCurrentUser()) {
      if (err instanceof ApiError && [401, 403, 404].includes(err.status)) {
        // oxlint-disable-next-line preserve-caught-error -- Next reads `cause`, and this one's digest answers the page with a 404.
        throw new Error(`${context} read failed with API ${err.status}`)
      }
      throw err
    }
    Sentry.captureException(err, { tags: { context } })
    return null
  }
}
