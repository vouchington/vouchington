import { randomUUID } from 'node:crypto'
import type { TransactionQuery } from '@data-stores/psql'
import { seedUser } from '../run-support.mts'

export async function seedOwnedCommunities(transaction: TransactionQuery, count: number) {
  const ids = Array.from({ length: count }, () => randomUUID())
  await transaction(
    `/* seedExplainOwnedCommunities */
    INSERT INTO communities (id, name, slug, created_by_id, created_via)
    SELECT id, 'EXPLAIN community fixture', 'explain-' || id, $2, 'system'
    FROM unnest($1::uuid[]) AS fixture(id)`,
    [ids, seedUser.id],
  )
  return ids
}
