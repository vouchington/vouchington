import { randomUUID } from 'node:crypto'
import { write } from '@data-stores/psql'
import { getDateFromUuidv7, mintUuidv7 } from '@modules/utils'
import { createTestUser } from '@voucha/test-helpers/entities/users'
import { createTestPost } from '@voucha/test-helpers/entities/create-test-entities'
import { insertTestUrlDirect } from '@voucha/test-helpers/entities/urls'
import {
  deleteTestRobotsTxtCache,
  removeTestCrawlUrlJobs,
  setTestRobotsTxtCache,
} from '@voucha/test-helpers/entities/dispatch'
import { insertTestPostRelatedUrlBatch } from '@voucha/test-helpers/entities/hostname-blocking'
import {
  insertTestCrawlDispatchPlanUrls,
  setTestCrawlDispatchPlanStates,
  analyzeTestCrawlDispatchPlanTables,
} from '@voucha/test-helpers/entities/crawl-dispatch-plans'
import { updateUrlHostname } from '@services/urls-hostnames/update'
import { getEntityRelationUrlTables } from '@services/entity-relations/url-tables'

/** Realistic selectivity belongs to the standalone EXPLAIN runner, never unit fixtures. */
export async function prepareCrawlDispatchScale() {
  const actor = await createTestUser()
  const suffix = randomUUID()
  const hostname = `crawl-plan-${suffix}.example.com`
  // Keep minted UUIDv7s in strict ascending order so afterId < tier1Ids < tier2Ids.
  const orderedIds = Array.from({ length: 1 + 1055 + 1055 }, () => mintUuidv7()).toSorted()
  const afterId = orderedIds[0]!
  const tier1Ids = orderedIds.slice(1, 1056)
  const tier2Ids = orderedIds.slice(1056)
  const target = (await insertTestUrlDirect(actor.id, `https://${hostname}/base`, {
    id: afterId,
  }))!
  await updateUrlHostname(target.hostname.id, { is_crawlable: true })
  await setTestRobotsTxtCache(hostname, 'User-agent: *\nAllow: /')
  const unrelated = (await insertTestUrlDirect(
    actor.id,
    `https://unrelated-${suffix}.example.com/base`,
  ))!
  await insertTestCrawlDispatchPlanUrls({
    ids: Array.from({ length: 10000 }, () => mintUuidv7()),
    hostname: unrelated.hostname.hostname,
    hostnameId: unrelated.hostname.id,
    actorId: actor.id,
  })
  const post = await createTestPost({ user: actor })
  await insertTestPostRelatedUrlBatch({
    postIds: tier1Ids.map(() => post.id),
    urlIds: tier1Ids,
    hostname,
    hostnameId: target.hostname.id,
    createdById: actor.id,
  })
  await insertTestPostRelatedUrlBatch({
    postIds: tier2Ids.map(() => post.id),
    urlIds: tier2Ids,
    hostname,
    hostnameId: target.hostname.id,
    createdById: actor.id,
    votesScoreUp: 0,
  })
  const nonTierDueHealthyIds = Array.from({ length: 901 }, () => mintUuidv7())
  const nonTierFreshFailingIds = Array.from({ length: 500 }, () => mintUuidv7())
  await insertTestCrawlDispatchPlanUrls({
    ids: [...nonTierDueHealthyIds, ...nonTierFreshFailingIds],
    hostname,
    hostnameId: target.hostname.id,
    actorId: actor.id,
  })
  const ownedUrlIds = [
    target.id,
    ...tier1Ids,
    ...tier2Ids,
    ...nonTierDueHealthyIds,
    ...nonTierFreshFailingIds,
  ]
  const sweepStartedAt = ownedSweepAfter(ownedUrlIds, 1)
  const sweepMs = new Date(sweepStartedAt).getTime()
  await Promise.all([
    setTestCrawlDispatchPlanStates({
      urlIds: [...tier1Ids.slice(0, 50), ...tier2Ids.slice(0, 50), ...nonTierDueHealthyIds],
      lastFetchSucceededAt: new Date(sweepMs - 40 * 86_400_000),
      lastFetchFailedAt: null,
    }),
    setTestCrawlDispatchPlanStates({
      urlIds: [target.id, ...tier1Ids.slice(100), ...tier2Ids.slice(100)],
      lastFetchSucceededAt: new Date(sweepMs - 12 * 3_600_000),
      lastFetchFailedAt: null,
    }),
    setTestCrawlDispatchPlanStates({
      urlIds: [...tier1Ids.slice(50, 100), ...tier2Ids.slice(50, 100)],
      lastFetchSucceededAt: null,
      lastFetchFailedAt: new Date(sweepMs - 2 * 3_600_000),
    }),
    setTestCrawlDispatchPlanStates({
      urlIds: nonTierFreshFailingIds,
      lastFetchSucceededAt: null,
      lastFetchFailedAt: new Date(sweepMs - 5 * 60_000),
    }),
  ])
  await analyzeTestCrawlDispatchPlanTables()
  const seededRows = await countCrawlDispatchCandidateRows()
  return {
    actorId: actor.id,
    hostname,
    hostnameId: target.hostname.id,
    unrelatedHostnameId: unrelated.hostname.id,
    postId: post.id,
    ownedUrlIds,
    afterId: target.id,
    sweepStartedAt,
    seededRows,
  }
}

/** Remove crawl-dispatch scale fixtures so later scenarios do not inherit skewed post-URL stats. */
export async function cleanupCrawlDispatchScale(fixture: {
  actorId: string
  hostname: string
  hostnameId: string
  unrelatedHostnameId: string
  postId: string
  ownedUrlIds: readonly string[]
}): Promise<void> {
  await removeTestCrawlUrlJobs(fixture.ownedUrlIds)
  await deleteTestRobotsTxtCache(fixture.hostname)
  await write(
    `/* cleanupCrawlDispatchScale:relations */ DELETE FROM relation__post__related__url WHERE subject_id = $1::uuid`,
    [fixture.postId],
  )
  await write(`/* cleanupCrawlDispatchScale:post */ DELETE FROM posts WHERE id = $1::uuid`, [
    fixture.postId,
  ])
  await write(
    `/* cleanupCrawlDispatchScale:urls */ DELETE FROM urls WHERE hostname_id = ANY($1::uuid[])`,
    [[fixture.hostnameId, fixture.unrelatedHostnameId]],
  )
  await write(
    `/* cleanupCrawlDispatchScale:hostnames */ DELETE FROM url_hostnames WHERE id = ANY($1::uuid[])`,
    [[fixture.hostnameId, fixture.unrelatedHostnameId]],
  )
  await write(`/* cleanupCrawlDispatchScale:actor */ DELETE FROM users WHERE id = $1::uuid`, [
    fixture.actorId,
  ])
  await write(
    `/* cleanupCrawlDispatchScale:vacuum */ VACUUM (ANALYZE) urls, url_crawl_states, url_hostnames, relation__post__related__url`,
  )
}

async function countCrawlDispatchCandidateRows(): Promise<Record<string, number>> {
  const tables = [
    'urls',
    'url_crawl_states',
    'url_hostnames',
    'crawls',
    'user_profile_links',
    ...getEntityRelationUrlTables(),
  ]
  const counts = tables.map(
    (table, index) =>
      `SELECT $${index + 1}::text AS relation, COUNT(*)::text AS count FROM "${table}"`,
  )
  const result = await write<{ relation: string; count: string }>(
    `/* countCrawlDispatchCandidateRows */ ${counts.join(' UNION ALL ')}`,
    tables,
  )
  if (result.rows.length !== tables.length) throw new Error('Missing candidate row counts')
  const seededRows: Record<string, number> = {}
  for (const row of result.rows) {
    if (!tables.includes(row.relation) || seededRows[row.relation] !== undefined)
      throw new Error(`Unexpected candidate relation ${row.relation}`)
    const count = Number(row.count)
    if (!Number.isSafeInteger(count) || count < 0)
      throw new Error(`Missing candidate row count for ${row.relation}`)
    seededRows[row.relation] = count
  }
  return seededRows
}

/** Explicit business cursor; never changes native UUID or audit clocks. */
export function ownedSweepAfter(ids: readonly string[], elapsedDays: number): string {
  const timestamps = ids.map(id => {
    const date = getDateFromUuidv7(id)
    if (!date || !Number.isFinite(date.getTime())) throw new Error('Missing owned UUID timestamp')
    return date.getTime()
  })
  return new Date(Math.max(...timestamps) + elapsedDays * 86400000).toISOString()
}
