import * as Sentry from '@sentry/nextjs'
import { ApiError } from '@vouchington/api-client'
import { unstable_rethrow } from 'next/navigation'

/**
 * For a section the page can do without. A signed-out response has no boundary around it, so a
 * failed read must not reach the document; it is reported and the section gets `null`.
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
