import { withPrimaryReads } from '@data-stores/psql'

/**
 * Wraps the loader of a cache that writes evict or a legal removal retires, so its nested `read()`
 * calls use the primary. A replica that trails that commit would put the old row back. Cursors,
 * `pipelineBatch` and `query(..., { readOnly: true })` must choose the primary themselves.
 */
export function fillFromPrimary<Key, Result>(
  load: (key: Key) => Promise<Result>,
): (key: Key) => Promise<Result> {
  return key => withPrimaryReads(() => load(key))
}
