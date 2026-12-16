import type { UserPurgePageResult } from '../user-purge-types.mts'

export async function runUserPurgePage<Result extends UserPurgePageResult>(
  runPage: () => Promise<Result>,
): Promise<Result> {
  for (let pass = 0; pass < 5; pass++) {
    const result = await runPage()
    if (!result.hasMore || !result.serializationDeferred) return result
  }
  throw new Error('User purge page was deferred by serialization conflicts on all 5 passes')
}
