import { beginTransaction, type TransactionQuery } from '@data-stores/psql'
import { seedUuid } from '../seed-data/common.mts'

const SEMANTIC_POST_COUNT = 40_000
/** One of every 400 seeded posts sits on the zero-distance 5% cluster; the rest stay at net 0. */
const POSITIVE_STRIDE = 400

/**
 * Give about 100 of the ~2000 nearest seeded posts a positive net vote for the duration of `run`,
 * so the hot candidate window mostly holds net-0 neighbours but still has real rows to page.
 */
export async function withPositiveSemanticNeighbours<T>(
  run: (transaction: TransactionQuery) => Promise<T>,
): Promise<T> {
  const ids = Array.from({ length: SEMANTIC_POST_COUNT / POSITIVE_STRIDE }, (_, index) =>
    seedUuid((index + 1) * POSITIVE_STRIDE - 1, '05'),
  )
  await using transaction = await beginTransaction()
  await transaction(
    `/* semanticHotPositiveNeighbours */
     UPDATE posts SET votes_score_up = votes_score_up + 1
     WHERE id = ANY($1::uuid[])`,
    [ids],
  )
  return await run(transaction)
}
