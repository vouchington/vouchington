import { write } from '@data-stores/psql'
import { assertNoLeftoverCommentPartitions } from './comment-descendant-partition-storage.mts'
import { assertNoLeftoverHackerNewsScalePartitions } from './hacker-news-scale-fixture.mts'
import { SEED_ANCHOR_DATE_ENV, assertSeedAnchorNotFuture } from './seed-anchor.mts'

/** Reject the shared database and dirty #4990 corpora before any ordinary EXPLAIN seed writes begin. */
export async function assertExplainSeedReady(): Promise<void> {
  assertSeedAnchorNotFuture(process.env[SEED_ANCHOR_DATE_ENV])
  const { rows } = await write<{ name: string }>(
    '/* assertExplainSeedReady */ SELECT current_database() AS name',
  )
  if (!rows[0]?.name || rows[0].name === 'voucha') {
    throw new Error('EXPLAIN seed requires a disposable database. Check DATABASE_URL in .env.')
  }
  await assertNoLeftoverCommentPartitions()
  await assertNoLeftoverHackerNewsScalePartitions()
}
