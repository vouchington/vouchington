import { write } from '@data-stores/psql'
import { getDateFromUuidv7, mintUuidv7 } from '@modules/utils'
import { createTestUser } from '@voucha/test-helpers/entities/users'
import { insertTestUrlDirect } from '@voucha/test-helpers/entities/urls'
import { insertTestReferralProgram } from '@voucha/test-helpers/entities/cards'
import { insertTestCrawlDispatchPlanUrls } from '@voucha/test-helpers/entities/crawl-dispatch-plans'
import {
  insertTestReferralCrawlPlanLinks,
  insertTestUnfurlDispatchPlanLinks,
  analyzeTestUnfurlDispatchPlanTable,
} from '@voucha/test-helpers/entities/unfurl-dispatch-plans'
import {
  cleanupCrawlDispatchScale,
  ownedSweepAfter,
  prepareCrawlDispatchScale,
} from './crawl-dispatch-scale.mts'

export { cleanupCrawlDispatchScale, prepareCrawlDispatchScale }

export async function prepareReferralCrawlScale() {
  const owner = await createTestUser()
  const referralProgramId = await insertTestReferralProgram({ createdById: owner.id })
  const base = (await insertTestUrlDirect(owner.id, `https://${mintUuidv7()}.example.com/base`))!
  const urlIds = Array.from({ length: 10004 }, () => mintUuidv7())
  await insertTestCrawlDispatchPlanUrls({
    ids: urlIds,
    hostname: base.hostname.hostname,
    hostnameId: base.hostname.id,
    actorId: owner.id,
  })
  const requestedAt = ownedSweepAfter([base.id, ...urlIds], 1)
  const backlog = await insertTestReferralCrawlPlanLinks({
    userId: owner.id,
    referralProgramId,
    urlIds: urlIds.slice(0, 10000),
    lastSuccessAt: requestedAt,
  })
  const skipped = await insertTestReferralCrawlPlanLinks({
    userId: owner.id,
    referralProgramId,
    urlIds: urlIds.slice(10000, 10002),
    lastSuccessAt: null,
    lastFailureAt: requestedAt,
  })
  const healthy = await insertTestReferralCrawlPlanLinks({
    userId: owner.id,
    referralProgramId,
    urlIds: urlIds.slice(10002),
    lastSuccessAt: new Date(new Date(requestedAt).getTime() - 8 * 86400000).toISOString(),
  })
  assertOwnedIdsWithinSweep([...skipped, ...healthy], requestedAt)
  await analyzeTestUnfurlDispatchPlanTable()
  return {
    sweepStartedAt: requestedAt,
    skipped,
    healthy,
    backlog,
    hostname: base.hostname.hostname,
  }
}

export async function prepareReferralUnfurlScale() {
  const owner = await createTestUser()
  const referralProgramId = await insertTestReferralProgram({ createdById: owner.id })
  const base = (await insertTestUrlDirect(owner.id, `https://${mintUuidv7()}.example.com/base`))!
  const urlIds = Array.from({ length: 10010 }, () => mintUuidv7())
  await insertTestCrawlDispatchPlanUrls({
    ids: urlIds,
    hostname: base.hostname.hostname,
    hostnameId: base.hostname.id,
    actorId: owner.id,
  })
  const dueAt = ownedSweepAfter([base.id, ...urlIds], 2)
  const backlog = await insertTestUnfurlDispatchPlanLinks({
    userId: owner.id,
    referralProgramId,
    urlIds: urlIds.slice(0, 10000),
    requestedAt: new Date(new Date(dueAt).getTime() + 1).toISOString(),
  })
  const ids = await insertTestUnfurlDispatchPlanLinks({
    userId: owner.id,
    referralProgramId,
    urlIds: urlIds.slice(10000),
    requestedAt: dueAt,
  })
  assertOwnedIdsWithinSweep(ids, dueAt)
  await analyzeTestUnfurlDispatchPlanTable()
  return { dueAt, ids, backlog }
}

/** Replay the referral-link volume once per database for plans that read it. */
export async function ensureDispatchWorkPlanSeeds(): Promise<void> {
  const { rows } = await write<{ seeded: boolean }>(
    `/* ensureDispatchWorkPlanSeeds:check */
     SELECT (SELECT COUNT(*) FROM user_referral_program_links) >= 20000 AS seeded`,
  )
  if (rows[0]?.seeded) return
  await prepareReferralCrawlScale()
  await prepareReferralUnfurlScale()
}

/** PostgreSQL allocates link IDs independently of the Node fixture clock. */
function assertOwnedIdsWithinSweep(ids: readonly string[], sweep: string): void {
  const upperTimestamp = new Date(sweep).getTime()
  for (const id of ids) {
    const date = getDateFromUuidv7(id)
    if (!date || !Number.isFinite(date.getTime()) || date.getTime() > upperTimestamp)
      throw new Error('Owned link UUID exceeds the business cursor cutoff')
  }
}
