import { streamVouchNotes } from '@services/account-data-requests/stream'
import { removeVouchNotesQuery } from '@services/entity-relations/delete'
import { removeBlockedVouchNotesQuery } from '@services/hostname-blocking/delete-url-relation-page'
import { eraseVouchNotesQuery } from '@services/users/delete-phase-account-data'
import { editUrlVouchNote } from '@services/entity-relations/url-vouch-note'
import { write } from '@data-stores/psql'
import { addFollowingNotes } from '@services/web-search/following-notes'
import { visibleVouchAuthor } from '@services/users/visible-sharer'
import {
  getReportableVouchNote,
  removeReportedVouchNote,
} from '@services/moderation-reports/reported-note'
import assert from 'node:assert/strict'
import { registerScenarioContract } from '../plan-expectations.mts'
import { heavyFollowUser, runAndCapture, seedUser } from '../run-support.mts'
import { findCommunityLinks, listVouchedLinks, searchLinks, searchWeb } from '../run-services.mts'

const PAGE_LIMIT = 25

const CRAWL_PARTITIONS = {
  crawl_chunks: 'A common term matches chunks across every crawl in the recency window.',
  crawls: 'The recency window spans many crawl id ranges.',
}

/** `seed` appears in every seeded chunk, so the ranked chunk input is the whole seeded corpus. */
export async function runWebSearchScenarios(): Promise<void> {
  registerScenarioContract('web-search-common-term', {
    expectations: [{ kind: 'queryBinds', token: 'LIMIT' }],
    crossPartition: CRAWL_PARTITIONS,
  })
  await runAndCapture('web-search-common-term', async () => {
    const page = await searchWeb({ query: 'seed', limit: PAGE_LIMIT })
    assert.equal(page.results.length, PAGE_LIMIT)
  })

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

  await runAndCapture('profile-vouch-visibility', async () => {
    await visibleVouchAuthor(heavyFollowUser, seedUser.id)
  })
  const {
    rows: [note],
  } = await write<{ id: string; url_id: string }>(
    `/* explainAnalyzeRun */ SELECT id,url_id FROM url_vouch_notes WHERE user_id=$1 LIMIT 1`,
    [seedUser.id],
  )
  assert.ok(note)
  registerScenarioContract('edit-vouch-note', {
    allowEmptyResult: true,
    expectations: [{ kind: 'maxProcessedRows', relation: 'url_vouch_notes', max: 1 }],
  })
  await runAndCapture(
    'edit-vouch-note',
    () => editUrlVouchNote(seedUser.id, note.url_id, 'A helpful guide.'),
    undefined,
    ['lockUrlVouchForNote', 'saveUrlVouchNote'],
  )
  const {
    rows: [report],
  } = await write<{ id: string }>(
    `/* explainAnalyzeRun */
    WITH opened AS (INSERT INTO moderation_cases (reported_user_id) VALUES ($1) ON CONFLICT DO NOTHING RETURNING id),
    selected AS (SELECT id FROM opened UNION ALL SELECT id FROM moderation_cases WHERE reported_user_id=$1 LIMIT 1)
    INSERT INTO moderation_reports (created_via,reporter_user_id,reported_user_id,case_id,reason,original_reason,url_vouch_note_id,reported_note)
    SELECT $$system$$,$2,$1,selected.id,$$spam$$,$$spam$$,$3,$$A helpful guide.$$ FROM selected ON CONFLICT (reporter_user_id, reported_user_id, follower_distribution_id, url_vouch_note_id) WHERE reviewed_at IS NULL AND reported_user_id IS NOT NULL AND community_id IS NULL AND moderation_transparency_community_id IS NULL DO UPDATE SET reported_note=EXCLUDED.reported_note RETURNING id`,
    [seedUser.id, heavyFollowUser.id, note.id],
  )
  assert.ok(report)
  await runAndCapture('reportable-vouch-note', async () => {
    await getReportableVouchNote(heavyFollowUser, seedUser.id, note.id)
  })
  registerScenarioContract('remove-reported-vouch-note', {
    allowEmptyResult: true, // DELETE without RETURNING has a zero-row root.
    expectations: [{ kind: 'maxProcessedRows', relation: 'url_vouch_notes', max: 1 }],
  })
  await runAndCapture('remove-reported-vouch-note', async () => {
    await removeReportedVouchNote(report.id, heavyFollowUser.id)
  })
  const following = await searchLinks(heavyFollowUser, 'following', {
    query: '',
    limit: PAGE_LIMIT,
  })
  await runAndCapture('following-vouch-notes', async () => {
    await addFollowingNotes(following.results)
  })

  // Signed-in viewers, so no result comes from the signed-out cache.
  for (const scope of ['community', 'following'] as const) {
    const id = `web-search-random-${scope}`
    registerScenarioContract(id, {
      expectations: [{ kind: 'queryBinds', token: 'LIMIT' }],
      crossPartition: CRAWL_PARTITIONS,
    })
    await runAndCapture(id, async () => {
      // Only the pick: the page it lands on may have no title, and the scenarios below read titles.
      const page = await findCommunityLinks(
        heavyFollowUser,
        scope,
        { query: '', limit: 1 },
        { previous: null },
      )
      assert.equal(page.rows.length, 1)
    })
  }
  const scenarios = [
    ['web-search-trusted', seedUser, 'web', 'seed', 'trusted'],
    ['web-search-most-vouched', seedUser, 'community', '', 'most_vouched'],
    ['web-search-following-most-vouched', heavyFollowUser, 'following', '', 'most_vouched'],
    ['web-search-site-only', seedUser, 'web', 'site:seed-host-1.example.com'],
    ['web-search-community', seedUser, 'community', ''],
    ['web-search-community-text', seedUser, 'community', 'seed-host-7'],
    ['web-search-following', heavyFollowUser, 'following', ''],
  ] as const
  for (const [id, viewer, scope, query, sort] of scenarios) {
    registerScenarioContract(id, {
      expectations: [{ kind: 'queryBinds', token: 'LIMIT' }],
      crossPartition: CRAWL_PARTITIONS,
    })
    await runAndCapture(id, async () => {
      const page = await searchLinks(viewer, scope, { sort, query, limit: PAGE_LIMIT })
      assert.ok(page.results.length > 0)
    })
  }
  await captureNoteLifecycle(seedUser.id, note.url_id)
}

async function captureNoteLifecycle(userId: string, urlId: string) {
  await editUrlVouchNote(userId, urlId, 'A helpful guide.')
  await runAndCapture('export-vouch-notes', async () => {
    for await (const note of streamVouchNotes(userId)) assert.ok(note)
  })
  registerScenarioContract('clear-vouch-note', {
    allowEmptyResult: true,
    expectations: [{ kind: 'maxProcessedRows', relation: 'url_vouch_notes', max: 1 }],
  })
  await runAndCapture('clear-vouch-note', () => editUrlVouchNote(userId, urlId, null), undefined, [
    'clearUrlVouchNote',
  ])
  const removals = [
    ['unvouch-notes', removeVouchNotesQuery(userId, [urlId]), 1],
    [
      'blocked-url-notes',
      removeBlockedVouchNotesQuery([{ subject_id: userId, object_id: urlId }]),
      1,
    ],
    ['erase-vouch-notes', eraseVouchNotesQuery(userId, 100), 100],
  ] as const
  for (const [id, statement, max] of removals) {
    await editUrlVouchNote(userId, urlId, 'A helpful guide.')
    registerScenarioContract(id, {
      allowEmptyResult: true,
      expectations: [{ kind: 'maxProcessedRows', relation: 'url_vouch_notes', max }],
    })
    await runAndCapture(id, async () => {
      await write(statement)
    })
  }
}
