import { beginTransaction } from '@data-stores/psql'
import { insertTestCommunity } from './communities.mts'

/**
 * Inserts a community but leaves its save open, so rows made later can commit first. Its id is
 * already taken. The save rolls back unless `commit` runs before disposal.
 */
export async function holdTestCommunitySave(
  options: Omit<Parameters<typeof insertTestCommunity>[0], 'query'>,
) {
  const query = await beginTransaction()
  try {
    const community = await insertTestCommunity({ ...options, query })
    return {
      community,
      commit: () => query.commit(),
      [Symbol.asyncDispose]: () => query[Symbol.asyncDispose](),
    }
  } catch (err) {
    await query[Symbol.asyncDispose]()
    throw err
  }
}
