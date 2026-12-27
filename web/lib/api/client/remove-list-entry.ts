'use client'

import { ApiError } from '@vouchington/api-client'

/** An entry that is already gone is removed: the reply to an earlier attempt can have been lost. */
export async function removeListEntry(removal: Promise<void>): Promise<void> {
  try {
    await removal
  } catch (err) {
    if (!(err instanceof ApiError) || err.status !== 404) throw err
  }
}
