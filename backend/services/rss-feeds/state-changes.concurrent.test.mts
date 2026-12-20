import { raceFeedSettingAppends } from '@voucha/test-helpers/rss-feed-setting-race'
import { createTestRssFeed } from '@voucha/test-helpers/rss-feed-create'
import { describe, expect, it } from 'vitest'
import { insertRssFeedStateChanges, type RssFeedStateKind } from './state-changes.mts'

describe('concurrent RSS feed setting changes', () => {
  it.each([
    ['enablement', 'discoverability'],
    ['discoverability', 'enablement'],
  ] as const)('projects both settings when %s commits before %s', async (first, second) => {
    const feed = await createTestRssFeed({})
    const append = (kind: RssFeedStateKind) =>
      insertRssFeedStateChanges(feed.id, [{ kind, is_enabled: false }], null)
    const rows = await raceFeedSettingAppends(
      feed.id,
      () => append(first),
      () => append(second),
    )
    expect(rows).toEqual([
      { change_type: first, latest: false, projected: false },
      { change_type: second, latest: false, projected: false },
    ])
  })
})
