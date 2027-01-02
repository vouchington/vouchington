import assert from 'node:assert/strict'
import { registerScenarioContract } from '../plan-expectations.mts'
import { runAndCapture, seedUser } from '../run-support.mts'
import { getUrlVouchSummaries, listVouchedLinks } from '../run-services.mts'
import { popularUrlId, prolificVoucherId } from '../seed-data/url-vouches.mts'

const PAGE_LIMIT = 25

/** Reads of one page's vouches and of one member's vouches. */
export async function runVouchReadScenarios(): Promise<void> {
  registerScenarioContract('my-vouched-links', {
    expectations: [{ kind: 'queryBinds', token: 'LIMIT' }],
    crossPartition: { crawls: 'Vouches include pages from any crawl partition.' },
  })
  await runAndCapture('my-vouched-links', async () => {
    await listVouchedLinks(seedUser.id, {
      query: 'seed site:example.com',
      sort: 'newest',
      limit: PAGE_LIMIT,
    })
  })

  // Each side reads at most one row past the default cap of 100; the viewer's own vouch is one more.
  registerScenarioContract('popular-link-vouch-count', {
    expectations: [
      { kind: 'maxProcessedRows', relation: 'relation__user__vouch__url', max: 102 },
      { kind: 'maxProcessedRows', relation: 'users', max: 101 },
    ],
  })
  await runAndCapture('popular-link-vouch-count', async () => {
    const summaries = await getUrlVouchSummaries(seedUser.id, [popularUrlId])
    assert.deepEqual(summaries.get(popularUrlId), {
      count: 100,
      count_capped: true,
      viewer_vouch_url_id: popularUrlId,
    })
  })

  // A page reads its own vouches, and looks up each once more for a newer vouch on the same page.
  registerScenarioContract('prolific-member-vouched-links', {
    expectations: [
      { kind: 'queryBinds', token: 'LIMIT' },
      {
        kind: 'maxProcessedRows',
        relation: 'relation__user__vouch__url',
        max: 2 * (PAGE_LIMIT + 1),
      },
    ],
    crossPartition: { crawls: 'Vouches include pages from any crawl partition.' },
  })
  await runAndCapture('prolific-member-vouched-links', async () => {
    const list = (query: string, after?: string) =>
      listVouchedLinks(prolificVoucherId, { query, sort: 'newest', limit: PAGE_LIMIT, after })
    const first = await list('')
    assert.ok(first.page_info.end_cursor)
    await list('', first.page_info.end_cursor)
    await list('seed')
  })
}
