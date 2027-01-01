import * as Sentry from '@sentry/nextjs'
import { bookmarkEntity, getEntityBookmarks, unbookmarkEntity } from '@/lib/api/client/bookmarks'
import { mayHaveCommitted } from '@/lib/api/write-outcome'

export async function saveEntityBookmark(
  entityType: string,
  entityId: string,
  predicate: string,
  active: boolean,
): Promise<'confirmed' | 'unconfirmed'> {
  try {
    if (active) await bookmarkEntity(entityType, entityId, predicate)
    else await unbookmarkEntity(entityType, entityId, predicate)
  } catch (err) {
    // A committed block also cleared the follow. Let both controls publish
    // the normal change only if the saved block matches this request.
    if (entityType !== 'user' || predicate !== 'block' || !mayHaveCommitted(err)) throw err
    const current = await getEntityBookmarks(entityType, entityId).catch((err_: unknown) => {
      Sentry.captureException(err_)
      return undefined
    })
    if (!current) return 'unconfirmed'
    if ((current.bookmarks.block === true) !== active) throw err
  }
  return 'confirmed'
}
