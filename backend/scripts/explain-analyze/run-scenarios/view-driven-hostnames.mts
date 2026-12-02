import { write } from '@data-stores/psql'
import { encodeCursor } from '@modules/pagination'
import { runAndCapture, seedParentTopicId, seedTopicId } from '../run-support.mts'
import { registerScenarioContract } from '../plan-expectations.mts'
import { seedUuid } from '../seed-data/common.mts'
import { searchBlockedHostnames, searchUrlHostnames } from '@services/urls-hostnames/search'

// This seeded substring matches 111 of the 1,000 hostnames, leaving enough rows for a second page.
const hostnameTextQuery = 'host-2'
const hostnameLowSelectivityQuery = 'com'
const hostnameTextPageLimit = 25

export async function runViewDrivenHostnameScenarios(): Promise<void> {
  registerScenarioContract('search-hostnames-trust', {
    expectations: [
      { kind: 'usesIndexes', indexes: ['idx_url_hostnames__listed_votes_score_sort__id'] },
      { kind: 'maxProcessedRows', relation: 'url_hostnames', max: 100 },
    ],
  })
  registerScenarioContract('search-hostnames-trust-by-topic', {
    expectations: [
      { kind: 'usesIndexes', indexes: ['idx_url_hostnames__topic_id__votes_score_sort__id'] },
      { kind: 'maxProcessedRows', relation: 'url_hostnames', max: 100 },
    ],
  })
  await runAndCapture('search-hostnames-trust', () =>
    searchUrlHostnames({ sort: 'trust', is_blocked: false, limit: 25 }),
  )
  await runAndCapture('search-hostnames-trust-by-topic', () =>
    searchUrlHostnames({ sort: 'trust', is_blocked: false, topic_id: seedTopicId, limit: 25 }),
  )
  registerScenarioContract('search-hostnames-topic-match-all', {
    expectations: [
      { kind: 'usesIndexes', indexes: ['idx_url_hostnames__topic_id__votes_score_sort__id'] },
      { kind: 'maxProcessedRows', relation: 'url_hostnames', max: 100 },
      { kind: 'maxProcessedRows', relation: 'topics', max: 3 },
      { kind: 'maxProcessedRows', relation: 'relation__topic__parent__topic', max: 2 },
    ],
  })
  await runAndCapture('search-hostnames-topic-match-all', async () => {
    const page = await searchUrlHostnames({
      sort: 'trust',
      topic_ids: [seedTopicId, seedParentTopicId],
      topic_match: 'all',
      include_descendants: true,
      limit: 25,
    })
    if (!page.results.some(hostname => hostname.id === seedUuid(0, '02')))
      throw new Error('All-of hostname descendant search omitted the seeded child hostname')
  })
  registerScenarioContract('search-blocked-hostnames', {
    expectations: [
      { kind: 'queryBinds', token: 'candidate_hostnames' },
      { kind: 'maxProcessedRows', relation: 'url_hostnames', max: 100 },
    ],
  })
  await runAndCapture('search-blocked-hostnames', () => searchBlockedHostnames({ limit: 25 }))
  // Hostnames inserted by the scenarios above and earlier domains sit in the trigram index's
  // fastupdate pending list until autovacuum flushes it. gincostestimate charges for those pages
  // (bitmap index scan cost 137 with 23 pending pages, 39 after a flush on this seed), and that
  // charge shrinks the generic plan's margin over the hostname_key walk by an amount that
  // depends on autovacuum timing. Flush it so the planner prices the index as steady-state
  // production leaves it.
  await write('/* flushUrlHostnameTrigramPendingList */ VACUUM (ANALYZE) url_hostnames')
  // The generic plan prices the trigram bitmap scan and an ordered hostname_key walk within a few
  // percent of each other at seed size, so the winner varies between runs on identical data and
  // statistics. Both read about 30 rows here (the walk stops after the page because 111 of 1,000
  // hostnames match); the row cap, not the index choice, is what the query guarantees.
  registerScenarioContract('url-hostname-search-text', {
    expectations: [
      { kind: 'queryBinds', token: 'candidate_hostnames' },
      {
        kind: 'usesIndexes',
        indexes: ['idx_url_hostnames__hostname_trgm', 'url_hostnames_hostname_key'],
        anyOf: true,
      },
      { kind: 'noSeqScan', relation: 'url_hostnames' },
      { kind: 'maxProcessedRows', relation: 'url_hostnames', max: 2432 },
    ],
  })
  let textCursor: string | undefined
  await runAndCapture('url-hostname-search-text', async () => {
    const page = await searchUrlHostnames({
      query: hostnameTextQuery,
      limit: hostnameTextPageLimit,
    })
    if (
      page.results.length !== hostnameTextPageLimit ||
      !page.page_info.has_next_page ||
      !page.page_info.end_cursor
    ) {
      throw new Error('Seeded hostname text search has no full first page and continuation cursor')
    }
    textCursor = page.page_info.end_cursor
  })
  if (!textCursor) throw new Error('Seeded hostname text search has no continuation cursor')
  registerScenarioContract('url-hostname-search-text-cursor', {
    expectations: [
      { kind: 'queryBinds', token: 'candidate_hostnames' },
      {
        kind: 'usesIndexes',
        indexes: ['idx_url_hostnames__hostname_trgm', 'url_hostnames_hostname_key'],
        anyOf: true,
      },
      { kind: 'noSeqScan', relation: 'url_hostnames' },
      { kind: 'maxProcessedRows', relation: 'url_hostnames', max: 2432 },
    ],
  })
  await runAndCapture('url-hostname-search-text-cursor', async () => {
    const page = await searchUrlHostnames({
      query: hostnameTextQuery,
      limit: hostnameTextPageLimit,
      after: textCursor,
    })
    if (
      page.results.length !== hostnameTextPageLimit ||
      !page.page_info.has_next_page ||
      !page.page_info.end_cursor
    ) {
      throw new Error('Seeded hostname text search cursor has no full continuation page')
    }
  })
  registerScenarioContract('url-hostname-search-text-low-selectivity', {
    expectations: [
      { kind: 'queryBinds', token: 'candidate_hostnames' },
      {
        kind: 'usesIndexes',
        indexes: ['idx_url_hostnames__hostname_trgm', 'url_hostnames_hostname_key'],
        anyOf: true,
      },
      { kind: 'noSeqScan', relation: 'url_hostnames' },
      // Custom walks hostname_key (~63 rows on full seed); generic scans hostname_trgm once (~3,767 rows on full seed, vs ~7,500 before).
      { kind: 'maxProcessedRows', relation: 'url_hostnames', max: 5_000 },
    ],
  })
  await runAndCapture('url-hostname-search-text-low-selectivity', async () => {
    const page = await searchUrlHostnames({
      query: hostnameLowSelectivityQuery,
      limit: hostnameTextPageLimit,
    })
    if (
      page.results.length !== hostnameTextPageLimit ||
      !page.page_info.has_next_page ||
      !page.page_info.end_cursor
    ) {
      throw new Error('Seeded low-selectivity hostname search has no full first page')
    }
  })
  // seed-host-100.example.com sits >2,000 rows deep in the .com match set (after all 2,006
  // seed-crawl-sweep-* and 11 seed-flags-* rows) with >800 .com rows still following it.
  const lowSelectivityDeepCursor = encodeCursor({
    name: 'seed-host-100.example.com',
    id: seedUuid(100, '02'),
  })
  registerScenarioContract('url-hostname-search-text-low-selectivity-deep-cursor', {
    expectations: [
      { kind: 'queryBinds', token: 'candidate_hostnames' },
      {
        kind: 'usesIndexes',
        indexes: ['idx_url_hostnames__hostname_trgm', 'url_hostnames_hostname_key'],
        anyOf: true,
      },
      { kind: 'noSeqScan', relation: 'url_hostnames' },
      // Custom walks hostname_key / BitmapAnd; generic scans hostname_trgm once (~3,767 rows on full seed, vs ~7,500 before).
      { kind: 'maxProcessedRows', relation: 'url_hostnames', max: 5_000 },
    ],
  })
  await runAndCapture('url-hostname-search-text-low-selectivity-deep-cursor', async () => {
    const page = await searchUrlHostnames({
      query: hostnameLowSelectivityQuery,
      limit: hostnameTextPageLimit,
      after: lowSelectivityDeepCursor,
    })
    if (
      page.results.length !== hostnameTextPageLimit ||
      !page.page_info.has_next_page ||
      !page.page_info.end_cursor
    ) {
      throw new Error('Seeded low-selectivity hostname deep cursor has no full continuation page')
    }
  })
}
