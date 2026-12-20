import { getPendingDescendantCleanupRootHostnames } from './cleanup-operation-ancestor.mts'
import type { TransactionQuery } from '@data-stores/psql/types'
import sql from 'sql-template-strings'
import type { HostnameBlockCleanupOperation } from './cleanup-operation.mts'

export type HostnameCandidate = { id: string; reversed_hostname: string }

export type LockedSubdomainCandidatePage = {
  /** Eligible rows still present when locked. */
  candidates: HostnameCandidate[]
  /** Rows in the unlocked ordered page; a concurrent change never shortens it. */
  pageSize: number
  /** Keyset position of the last unlocked page row. */
  pageAfter: string | undefined
}

export async function lockHostnameBlockSubdomainCandidatePage(
  query: TransactionQuery,
  operation: HostnameBlockCleanupOperation,
  afterReversedHostname: string | undefined,
  limit: number,
): Promise<LockedSubdomainCandidatePage> {
  const reversedRoot = operation.hostname.split('.').toReversed().join('.')
  const statement = sql`/* readHostnameBlockSubdomainCandidatePage */
      SELECT child.id, child.reversed_hostname
      FROM url_hostnames child
      WHERE child.reversed_hostname COLLATE "C" >= ${`${reversedRoot}.`}
        AND child.reversed_hostname COLLATE "C" < ${`${reversedRoot}/`}`
  if (afterReversedHostname) {
    statement.append(sql` AND child.reversed_hostname COLLATE "C" > ${afterReversedHostname}`)
  }
  statement.append(sql`
      ORDER BY child.reversed_hostname COLLATE "C", child.id
      LIMIT ${limit}
  `)
  const { rows } = await query<HostnameCandidate>(statement)
  const ids = await projectionHostnameIds(query, operation.blockId, rows)
  const page = { pageSize: rows.length, pageAfter: rows.at(-1)?.reversed_hostname }
  if (!ids.length) return { ...page, candidates: [] }

  const { rows: candidates } =
    // lock-reason: prevents: deadlock if projection takes the cleanup root before a child hostname; writer: blockHostname takes the child before attaching to the ancestor.
    await query<HostnameCandidate>(sql`/* lockHostnameBlockSubdomainCandidatePage */
    SELECT child.id, child.reversed_hostname FROM url_hostnames child
    WHERE child.id = ANY(${ids}::uuid[])
    ORDER BY child.id
    FOR NO KEY UPDATE OF child
  `)
  return { ...page, candidates }
}

export async function projectionHostnameIds(
  query: TransactionQuery,
  blockId: string,
  candidates: HostnameCandidate[],
): Promise<string[]> {
  const pendingDescendantRoots = await getPendingDescendantCleanupRootHostnames(
    query,
    blockId,
    candidates.map(candidate => candidate.reversed_hostname),
  )
  return candidates.flatMap(candidate =>
    candidate.reversed_hostname
      .split('.')
      .some((_, index, labels) => pendingDescendantRoots.has(labels.slice(0, index + 1).join('.')))
      ? []
      : [candidate.id],
  )
}
