import { resolveFriendReferencePage } from '@services/oauth-accounts/resolve-friend-reference-page'
import { captureEmptyPage } from '@voucha/test-helpers/query-routing'
import { describe, expect, it } from 'vitest'
import { eraseUnlinkedFriendEdges, providers } from '../cleanup-unlinked-friend-edges.mts'
import { PLANS } from '../cleanup-operational-tombstone-plans.mts'
import {
  deleteUnreferencedTombstonePage,
  listCandidates,
} from '../cleanup-operational-tombstone-candidates.mts'

describe('cleanup table routing', () => {
  it.each(providers)('resolves pending references for %s', async provider => {
    const { query, statements } = captureEmptyPage()
    await resolveFriendReferencePage(query, provider, crypto.randomUUID(), 1)
    expect(statements()).toEqual([
      expect.stringContaining(`UPDATE ${provider}_friends target`),
      expect.stringContaining(`FROM ${provider}_accounts account`),
    ])
  })

  it.each(providers)('erases both edge directions and completes cleanup for %s', async provider => {
    const { query, statements } = captureEmptyPage()
    await eraseUnlinkedFriendEdges(
      query,
      provider,
      { id: crypto.randomUUID(), cutoff: new Date().toISOString() },
      1,
    )
    expect(statements()).toEqual([
      expect.stringContaining(`DELETE FROM ${provider}_friends `),
      expect.stringContaining(`DELETE FROM ${provider}_friends `),
      expect.stringContaining(`FROM ${provider}_friends `),
      expect.stringContaining(`UPDATE ${provider}_accounts`),
    ])
  })

  const families = Object.keys(PLANS) as (keyof typeof PLANS)[]
  const unreferenced = (family: keyof typeof PLANS) =>
    family === 'activitypub_post_likes' || family === 'app_attestation_keys'

  it.each(families.filter(unreferenced))(
    'scans and deletes from the configured table for %s',
    async family => {
      const { query, statements } = captureEmptyPage()
      const table = PLANS[family].table
      await deleteUnreferencedTombstonePage(query, family, new Date(), 1)
      expect(statements()).toEqual([expect.stringContaining(`DELETE FROM ${table} source`)])
      expect(statements()[0]).toContain(`SELECT source.id FROM ${table} source`)
    },
  )

  it.each(families.filter(family => !unreferenced(family)))(
    'scans the configured tombstone table for %s',
    async family => {
      const { query, statements } = captureEmptyPage()
      const table = PLANS[family].table
      await listCandidates(query, family, new Date(), 1, {
        cursor_at: null,
        cursor_record_id: null,
        sweep_cutoff_at: null,
      })
      expect(statements()).toEqual([expect.stringContaining(`FROM ${table} source`)])
    },
  )
})
