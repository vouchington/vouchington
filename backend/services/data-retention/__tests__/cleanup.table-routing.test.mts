import { resolveFriendReferencePage } from '@services/oauth-accounts/resolve-friend-reference-page'
import type { TransactionQuery } from '@data-stores/psql'
import { describe, expect, it, vi } from 'vitest'
import { eraseUnlinkedFriendEdges, providers } from '../cleanup-unlinked-friend-edges.mts'
import { PLANS } from '../cleanup-operational-tombstone-plans.mts'
import {
  deleteUnreferencedTombstonePage,
  listCandidates,
} from '../cleanup-operational-tombstone-candidates.mts'

function captureEmptyPage() {
  const record = vi.fn<(text: string) => void>()
  const query = (async (text: string) => {
    record(text)
    return { rows: [], rowCount: 0 }
  }) as unknown as TransactionQuery
  return { query, statements: () => record.mock.calls.map(([text]) => text) }
}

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

  it.each(Object.keys(PLANS) as (keyof typeof PLANS)[])(
    'targets the configured tombstone table for %s',
    async family => {
      const { query, statements } = captureEmptyPage()
      if (family === 'activitypub_post_likes' || family === 'app_attestation_keys')
        await deleteUnreferencedTombstonePage(query, family, new Date(), 1)
      else
        await listCandidates(query, family, new Date(), 1, {
          cursor_at: null,
          cursor_record_id: null,
          sweep_cutoff_at: null,
        })
      expect(statements()).toEqual([expect.stringContaining(`FROM ${PLANS[family].table} source`)])
    },
  )
})
