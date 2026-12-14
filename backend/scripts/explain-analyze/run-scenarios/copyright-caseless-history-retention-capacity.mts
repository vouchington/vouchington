import assert from 'node:assert/strict'
import { retireCopyrightCaselessHistoryPage } from '@services/copyright-notices/retention-caseless-history'

type CopyrightHistorySweep = Parameters<typeof retireCopyrightCaselessHistoryPage>[0]
type CopyrightHistoryCursor = NonNullable<CopyrightHistorySweep['after']>
import { DEFAULT_DATA_RETENTION_CONFIG } from '@services/data-retention/config'
import { registerScenarioContract } from '../plan-expectations.mts'
import { runAndCapture } from '../run-support.mts'
import { seedDeliveryReplayRetentionCorpus } from './copyright-caseless-history-retention-seed.mts'
import { seedRepeatReviewRetentionCorpus } from './copyright-repeat-review-retention-seed.mts'

const CASELESS_HISTORY_BEFORE = '2007-01-01T00:00:00.000Z'
const pageSize = DEFAULT_DATA_RETENTION_CONFIG.batch_size

type CaselessFamilyConfig = {
  family: CopyrightHistorySweep['family']
  relation: string
  lockRelation: string
  selectorIndex: string
  eligibilityFunction: string
  maxEligibilityCalls: (retiredOnPage: number) => number
  localSettingKey: string
  authorizeQuery: string
  queryNames: readonly [string, string, string]
}

const FAMILY_CONFIG: Record<CopyrightHistorySweep['family'], CaselessFamilyConfig> = {
  repeatReviews: {
    family: 'repeatReviews',
    relation: 'copyright_repeat_infringer_reviews',
    lockRelation: 'users',
    selectorIndex: 'copyright_repeat_infringer_reviews_default_outcome_at_id_idx',
    eligibilityFunction: 'fn_copyright_repeat_review_retirement_eligible',
    maxEligibilityCalls: retiredOnPage => pageSize + retiredOnPage,
    localSettingKey: 'app.copyright_repeat_review_retirement',
    authorizeQuery: 'enableCopyrightRepeatReviewRetirement',
    queryNames: [
      'selectExpiredCopyrightRepeatReviews',
      'lockCopyrightReviewRetirementAccounts',
      'deleteExpiredCopyrightRepeatReviews',
    ],
  },
  deliveryReplay: {
    family: 'deliveryReplay',
    relation: 'copyright_notice_lifecycle_changes',
    lockRelation: 'copyright_notice_email_intakes',
    selectorIndex: 'copyright_notice_lifecycle_changes_default_id_idx',
    eligibilityFunction: 'fn_reject_copyright_notice_immutable_evidence',
    maxEligibilityCalls: retiredOnPage => retiredOnPage,
    localSettingKey: 'app.copyright_caseless_lifecycle_retirement',
    authorizeQuery: 'enableCaselessCopyrightLifecycleRetirement',
    queryNames: [
      'selectExpiredCaselessCopyrightLifecycle',
      'lockCaselessCopyrightLifecycleIntakes',
      'deleteExpiredCaselessCopyrightLifecycle',
    ],
  },
}

async function captureCaselessPage(
  config: CaselessFamilyConfig,
  scenario: string,
  seededRows: Record<string, number>,
  protectedOnPage: number,
  restoreDeleted: () => Promise<void>,
  after?: CopyrightHistoryCursor,
): Promise<CopyrightHistoryCursor> {
  const retiredOnPage = pageSize - protectedOnPage
  const sweep: CopyrightHistorySweep = {
    family: config.family,
    before: CASELESS_HISTORY_BEFORE,
    ...(after ? { after } : {}),
  }
  registerScenarioContract(scenario, {
    seededRows,
    expectations: [
      { kind: 'queryBinds', token: 'LIMIT', queryContains: config.queryNames[0] },
      { kind: 'queryBinds', token: 'ANY', queryContains: config.queryNames[1] },
      { kind: 'queryBinds', token: 'ANY', queryContains: config.queryNames[2] },
      {
        kind: 'usesIndexes',
        indexes: [config.selectorIndex],
        queryContains: config.queryNames[0],
        noSort: true,
      },
      { kind: 'maxProcessedRows', relation: config.relation, captureIndex: 0, max: pageSize },
      { kind: 'maxProcessedRows', relation: config.lockRelation, captureIndex: 1, max: pageSize },
      {
        kind: 'maxProcessedRows',
        relation: config.relation,
        captureIndex: 2,
        max: pageSize + retiredOnPage,
      },
      {
        kind: 'maxFunctionCalls',
        function: config.eligibilityFunction,
        captureIndex: 2,
        max: config.maxEligibilityCalls(retiredOnPage),
      },
      { kind: 'maxInputRows', nodeType: 'Sort', max: 0, captureIndex: 0 },
      { kind: 'maxInputRows', nodeType: 'Sort', max: 0, captureIndex: 2 },
    ],
  })
  let nextCursor: CopyrightHistoryCursor | undefined
  await runAndCapture(
    scenario,
    async () => {
      const page = await retireCopyrightCaselessHistoryPage(sweep, pageSize)
      assert.equal(page.scanned, pageSize)
      assert.equal(page.retired, retiredOnPage)
      assert.ok(page.next)
      nextCursor = page.next
    },
    undefined,
    config.queryNames,
    {
      exactCapturedNames: [
        config.queryNames[0],
        config.queryNames[1],
        config.authorizeQuery,
        config.queryNames[2],
      ],
      afterCapture: restoreDeleted,
      localSettings: { [config.localSettingKey]: 'on' },
      useWallClock: true,
    },
  )
  assert.ok(nextCursor)
  return nextCursor
}

export async function runCopyrightCaselessHistoryRetentionCapacity(): Promise<void> {
  const repeatSeed = await seedRepeatReviewRetentionCorpus(pageSize)
  const repeatRows = {
    copyright_repeat_infringer_reviews: repeatSeed.oldCount + repeatSeed.recentCount,
    users: repeatSeed.oldCount,
  }
  const firstRepeatCursor = await captureCaselessPage(
    FAMILY_CONFIG.repeatReviews,
    'copyright-repeat-review-retention-first-page',
    repeatRows,
    repeatSeed.protectedFirstPage,
    repeatSeed.restoreDeleted,
  )
  await captureCaselessPage(
    FAMILY_CONFIG.repeatReviews,
    'copyright-repeat-review-retention-continuation',
    repeatRows,
    repeatSeed.protectedSecondPage,
    repeatSeed.restoreDeleted,
    firstRepeatCursor,
  )

  const replaySeed = await seedDeliveryReplayRetentionCorpus(pageSize)
  const replayRows = {
    copyright_notice_lifecycle_changes: replaySeed.oldCount + replaySeed.recentCount,
    copyright_notice_email_intakes: replaySeed.oldCount + 1,
    copyright_notice_delivery_work_items: replaySeed.oldCount + 1,
  }
  const firstReplayCursor = await captureCaselessPage(
    FAMILY_CONFIG.deliveryReplay,
    'copyright-delivery-replay-retention-first-page',
    replayRows,
    replaySeed.protectedFirstPage,
    replaySeed.restoreDeleted,
  )
  await captureCaselessPage(
    FAMILY_CONFIG.deliveryReplay,
    'copyright-delivery-replay-retention-continuation',
    replayRows,
    replaySeed.protectedSecondPage,
    replaySeed.restoreDeleted,
    firstReplayCursor,
  )
}
