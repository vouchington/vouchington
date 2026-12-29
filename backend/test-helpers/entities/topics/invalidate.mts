import { getTopicCacheKeys } from '../../../services/entity-cache/keys.mts'
import { invalidateResolvedTopicKeysStrict } from '../../../services/entity-cache/invalidate-strict.mts'

export async function invalidateTestTopics(...keys: (string | null)[]) {
  await invalidateResolvedTopicKeysStrict(await getTopicCacheKeys(...keys))
}
