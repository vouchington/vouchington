import * as Sentry from '@sentry/nextjs'
import { unstable_rethrow } from 'next/navigation'

/**
 * For a section the page can do without. A signed-out response has no boundary around it, so a
 * failed read must not reach the document; it is reported and the section gets `null`.
 */
export async function readOptionalSection<T>(request: Promise<T>, context: string) {
  try {
    return await request
  } catch (err) {
    unstable_rethrow(err)
    Sentry.captureException(err, { tags: { context } })
    return null
  }
}
