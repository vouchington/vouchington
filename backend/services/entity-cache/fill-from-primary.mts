import { withPrimaryReads } from '@data-stores/psql'

/**
 * Wraps the loader of a cache that writes evict, so every read it makes uses the primary. A replica
 * that trails the evicting commit would put the old row back until the TTL ends.
 */
export function fillFromPrimary<Key, Result>(
  load: (key: Key) => Promise<Result>,
): (key: Key) => Promise<Result> {
  return key => withPrimaryReads(() => load(key))
}
