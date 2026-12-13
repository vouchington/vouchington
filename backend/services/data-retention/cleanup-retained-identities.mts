import { beginTransaction, type TransactionQuery } from '@data-stores/psql'
import { observeSharedDbScope } from '@data-stores/psql/shared-db-scope-observer'
import { sharedDbIdsScope } from '@vouchington/postgres/query-telemetry'
import { ROOT_FAMILIES } from './retained-identity-root-references.mts'

export { ROOT_FAMILIES } from './retained-identity-root-references.mts'

export type RetainedIdentityFamily = keyof typeof ROOT_FAMILIES
export type RetainedIdentityCleanupPage = {
  family: RetainedIdentityFamily
  scanned: number
  deleted: number
  hasMore: boolean
}
/** One bounded keyset page per concrete family; this sweep does not determine referenced-row expiry. */
export async function cleanupRetainedIdentityRoots(
  pageSize = 1_000,
  idsByFamily?: Partial<Record<RetainedIdentityFamily, readonly string[]>>,
  options?: { query?: TransactionQuery },
): Promise<RetainedIdentityCleanupPage[]> {
  if (!Number.isSafeInteger(pageSize) || pageSize < 1 || pageSize > 1_000)
    throw new RangeError('Retained identity cleanup page size must be between 1 and 1000')
  const results: RetainedIdentityCleanupPage[] = []
  for (const family of Object.keys(ROOT_FAMILIES) as RetainedIdentityFamily[]) {
    const ids = idsByFamily?.[family]
    if (idsByFamily && !ids?.length) continue
    if (ids && ids.length > pageSize)
      throw new RangeError('Scoped retained identity cleanup must fit one page')
    observeSharedDbScope('cleanupRetainedIdentityRoots', sharedDbIdsScope(ids))
    // oxlint-disable-next-line no-await-in-loop -- each family has an independent bounded cursor transaction
    results.push(await cleanupRetainedIdentityFamily(family, pageSize, ids, options?.query))
  }
  return results
}
async function cleanupRetainedIdentityFamily(
  family: RetainedIdentityFamily,
  pageSize: number,
  identityIds?: readonly string[],
  transaction?: TransactionQuery,
): Promise<RetainedIdentityCleanupPage> {
  // The root determines the full reference list, including generated relation tables.
  const { table, references } = ROOT_FAMILIES[family]
  await using owned = transaction ? undefined : await beginTransaction()
  const query = transaction ?? owned!
  if (!identityIds)
    await query(
      `/* ensureRetainedIdentityCleanupCursor */
        INSERT INTO retained_identity_cleanup_cursors (family) VALUES ($1) ON CONFLICT DO NOTHING`,
      [family],
    )
  const progress = identityIds
    ? null
    : (
        await query<{ cursor_identity_id: string | null }>(
          `/* readRetainedIdentityCleanupProgress */
          SELECT cursor_identity_id FROM retained_identity_cleanup_cursors WHERE family = $1`,
          [family],
        )
      ).rows[0]
  // Keep the resume predicate unconditional. A nullable-cursor OR makes a generic plan
  // filter every earlier identity before reaching the first row of a later page.
  const { rows: candidates } = identityIds
    ? await query<{ id: string }>(
        `/* listRetainedIdentityCleanupCandidates:scoped */
         SELECT id FROM ${table} WHERE id = ANY($1::uuid[])
         ORDER BY id LIMIT $2`,
        [identityIds, pageSize + 1],
      )
    : progress?.cursor_identity_id
      ? await query<{ id: string }>(
          `/* listRetainedIdentityCleanupCandidates:resume */
           SELECT id FROM ${table} WHERE id > $1::uuid
           ORDER BY id LIMIT $2`,
          [progress.cursor_identity_id, pageSize + 1],
        )
      : await query<{ id: string }>(
          `/* listRetainedIdentityCleanupCandidates:first */
           SELECT id FROM ${table} ORDER BY id LIMIT $1`,
          [pageSize + 1],
        )
  const page = candidates.slice(0, pageSize)
  const unreferenced = references
    .map(([owner, column]) => `NOT EXISTS (SELECT 1 FROM ${owner} WHERE ${column} = locked.id)`)
    .join(' AND ')
  const { rowCount } = await query(
    `/* deleteUnreferencedRetainedIdentityPage */
    WITH locked AS MATERIALIZED (
      -- lock-reason: prevents: deleting an identity under admission; writer: live or retained reference creation.
      SELECT root.id FROM ${table} root
      JOIN unnest($1::uuid[]) candidate(id) ON candidate.id = root.id
      ORDER BY root.id FOR UPDATE OF root SKIP LOCKED
    )
    DELETE FROM ${table} target USING locked
    WHERE target.id = locked.id AND ${unreferenced}`,
    [page.map(row => row.id)],
  )
  const hasMore = candidates.length > pageSize
  if (!identityIds)
    await query(
      `/* checkpointRetainedIdentityCleanup */
      UPDATE retained_identity_cleanup_cursors SET cursor_identity_id = $2 WHERE family = $1`,
      [family, hasMore ? page.at(-1)!.id : null],
    )
  await owned?.commit()
  return { family, scanned: page.length, deleted: rowCount ?? 0, hasMore }
}
