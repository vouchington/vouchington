/**
 * Ids with this prefix sort after every UUIDv7, so a post stored under one is counted by every
 * unbounded growth read until it is deleted. ci/backend-leak-check.sql fails a shard that leaves
 * one behind, and the ast-grep rule `backend-test-sentinel-literals` keeps the literal in this file.
 */
const HIGHEST_POST_ID_PREFIX = 'ffffffff-ffff-7fff'

/** The largest post id a cursor can name. Never store a post under it. */
export const HIGHEST_POST_ID = `${HIGHEST_POST_ID_PREFIX}-bfff-ffffffffffff`

/**
 * A storable id after every real post. `prefix` is nine hex characters owned by the caller, so
 * parallel tests never collide; `sequence` (1-999) orders the ids it creates. The caller deletes
 * the posts before the file ends.
 */
export function createHighestPostId(prefix: string, sequence: number): string {
  return `${HIGHEST_POST_ID_PREFIX}-8000-${prefix}${String(sequence).padStart(3, '0')}`
}
