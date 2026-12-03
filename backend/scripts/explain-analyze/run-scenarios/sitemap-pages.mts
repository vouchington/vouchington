import { beginTransaction, write } from '@data-stores/psql'
import { readPostsForDayPage } from '@services/sitemaps/daily-queries'
import { readSitemapFamilyPage } from '@services/sitemaps/family-queries'
import { registerScenarioContract } from '../plan-expectations.mts'
import { runDeletedParentPageScenarios } from './deleted-parent-pages.mts'
import { runAndCapture } from '../run-support.mts'
import {
  seedSitemapLandingPages,
  sitemapLandingDeepCursorId,
  sitemapLandingHighWaterId,
} from './sitemap-page-seeds.mts'
import { postSeedTimestampMs, seedUuid } from '../seed-data/common.mts'

/** Existing representative seeds exercise both source bounds and expanded topic URLs. */
export async function runSitemapPageScenarios(): Promise<void> {
  registerScenarioContract('sitemap-users-page', {
    expectations: [
      { kind: 'usesIndexes', indexes: ['users_pkey'] },
      { kind: 'maxProcessedRows', relation: 'users', max: 25 },
    ],
  })
  await runAndCapture('sitemap-users-page', async () => {
    const page = await readSitemapFamilyPage('users', {
      highWaterId: seedUuid(19999, '01'),
      afterId: seedUuid(19900, '01'),
      afterPath: '/user/seeduser19900',
      limit: 11,
    })
    if (page.length !== 11) throw new Error('Missing bounded sitemap user source page')
  })

  registerScenarioContract('sitemap-topics-page', {
    expectations: [
      { kind: 'usesIndexes', indexes: ['topics_pkey'] },
      { kind: 'maxProcessedRows', relation: 'topics', max: 25 },
    ],
  })
  await runAndCapture('sitemap-topics-page', async () => {
    const page = await readSitemapFamilyPage('topics', {
      highWaterId: seedUuid(2499, '04'),
      afterId: seedUuid(2400, '04'),
      afterPath: '/topic/seed-topic-2400/posts',
      limit: 11,
    })
    if (page.length !== 11) throw new Error('Missing bounded sitemap topic source page')
  })

  try {
    await using transaction = await beginTransaction()
    await seedSitemapLandingPages(transaction)
    for (const [scenario, afterId] of [
      ['sitemap-landing-pages-page', undefined],
      ['sitemap-landing-pages-deep-page', sitemapLandingDeepCursorId],
    ] as const) {
      registerScenarioContract(scenario, {
        expectations: [
          { kind: 'usesIndexes', indexes: ['user_landing_pages_pkey'] },
          { kind: 'maxProcessedRows', relation: 'user_landing_pages', max: 125 },
        ],
        seededRows: { user_landing_page_items: 100 },
      })
      await runAndCapture(
        scenario,
        async () => {
          const page = await readSitemapFamilyPage('landing-pages', {
            highWaterId: sitemapLandingHighWaterId,
            ...(afterId ? { afterId } : {}),
            limit: 11,
            query: transaction,
          })
          if (page.length !== 11) throw new Error('Missing eligible sitemap landing page entries')
        },
        undefined,
        undefined,
        { transaction },
      )
    }
  } finally {
    // Rollback restores statistics rows, but relation tuple counts are updated in place.
    await write(
      '/* analyzeAfterSitemapLandingPages */ ANALYZE user_landing_pages, user_landing_page_items',
    )
  }

  registerScenarioContract('sitemap-post-day-page', {
    expectations: [{ kind: 'maxProcessedRows', relation: 'posts', max: 5000 }],
  })
  await runAndCapture('sitemap-post-day-page', async () => {
    const day = new Date(postSeedTimestampMs(0)).toISOString().slice(0, 10)
    const page = await readPostsForDayPage('discussion', day, { limit: 11 })
    if (page.length === 0 || page.length > 11)
      throw new Error('Missing bounded sitemap post-day source page')
  })

  // Same order as the runner: deleted-parent pages follow the sitemap source pages.
  await runDeletedParentPageScenarios()
}
