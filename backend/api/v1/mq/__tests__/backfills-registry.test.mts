import { describe, it, expect, onTestFinished } from 'vitest'
import { runInsideTestWorkerProcessor as withoutFlush } from '@vouchington/worker-runtime/testing'
import {
  getPublicBaseTableNamesForTest,
  isDeduplicatedEnqueue,
  readEnqueuedJob,
} from '@voucha/test-helpers'
import { backgroundQueue as activitypub } from '@voucha/test-helpers/shared-background-queue'
import { scheduledJobManifest as activitypubScheduledJobManifest } from '@queues/activitypub/enqueues/schedules'
import { scheduledJobManifest as embeddingReconciliationManifest } from '@queues/gemini-embeddings-batch/enqueues/schedules'
import { backgroundCpu as gemini_embeddings_batch } from '@queues/background-cpu/queues'
import { background } from '@queues/background/queues'
import { EXISTING_DISPATCHER_BACKFILLS } from '@services/queue-monitoring/backfills-existing-dispatchers'
import { BACKFILL_REGISTRY } from '@services/queue-monitoring/backfills-registry'
import { findQueueByName } from '@services/queue-monitoring/queue-inventory'
import { holdBackgroundDomain } from '../../../../../test-helpers/shared-background-worker.mts'

const ALLOWED_EXTERNAL_SOURCES = new Set(['external:ses-inbound-s3'])
const EXPECTED_EXISTING_DISPATCHER_BACKFILL_IDS = new Set([
  'community-ban-reconciliation',
  'crawl-hostnames-dispatch',
  'crawl-tier1-dispatch',
  'crawl-tier2-dispatch',
  'sitemaps-nightly-week',
  'sitemaps-weekly-month',
  'sitemaps-monthly-archive',
  'gemini-embeddings-poll-dispatch',
  'gemini-embedding-reconciliation',
  'bloom-filters-posts',
  'bloom-filters-topics',
  'bloom-filters-users',
  'bloom-filters-communities',
  'bloom-filters-rss-feed-items',
  'vote-weight-age-milestones',
  'vote-weight-membership-expirations',
  'vote-weight-family-source-changes',
  'vote-weight-dirty-markers',
  'relation-election-updates',
  'find-your-friends-dispatch-facebook',
  'find-your-friends-dispatch-x',
  'find-your-friends-dispatch-github',
  'oauth-authorization-exchange-dispatch',
  'topic-aliases-category-mapping-reconciliation',
])

describe('BACKFILL_REGISTRY', () => {
  it('enqueues a recovery sweep from the community ban reconciliation backfill', async () => {
    const entry = BACKFILL_REGISTRY.find(
      candidate => candidate.id === 'community-ban-reconciliation',
    )!
    const queue = findQueueByName(entry.queue_name)!
    const job = await readEnqueuedJob(queue, await entry.trigger())
    onTestFinished(() => job.remove())
    expect(job).toMatchObject({ name: 'community-ban-reconciliation.sweepCommunityBans', data: {} })
  })

  it('starts all four embedding reconciliation roots from its operator entry', async () => {
    const entry = BACKFILL_REGISTRY.find(
      candidate => candidate.id === 'gemini-embedding-reconciliation',
    )
    if (!entry) throw new Error('Embedding reconciliation backfill missing')
    const enqueued = await entry.trigger()
    if (!Array.isArray(enqueued)) throw new Error('Expected all four root enqueues')
    const expected = [
      { name: 'gemini-embeddings.reconcile_existing', data: { entityType: 'topics' } },
      { name: 'gemini-embeddings.reconcile_existing', data: { entityType: 'posts' } },
      { name: 'gemini-embeddings.reconcile_existing', data: { entityType: 'rss_feed_items' } },
      { name: 'gemini-embeddings.post_trigger_recovery', data: {} },
    ]
    expect(enqueued).toHaveLength(expected.length)
    expect(
      embeddingReconciliationManifest.jobs
        .filter(job => expected.some(root => root.name === job.template.name))
        .map(job => ({ name: job.template.name, data: job.template.data })),
    ).toEqual(expected)
    for (const [index, result] of enqueued.entries()) {
      if (isDeduplicatedEnqueue(result)) continue
      await expect(readEnqueuedJob(gemini_embeddings_batch, result)).resolves.toMatchObject(
        expected[index]!,
      )
    }
  })
  it('registers every existing self-healing dispatcher backfill', () => {
    const existingDispatcherIds = new Set(
      EXISTING_DISPATCHER_BACKFILLS.map(backfill => backfill.id),
    )
    const registeredIds = new Set(BACKFILL_REGISTRY.map(backfill => backfill.id))

    expect(existingDispatcherIds).toEqual(EXPECTED_EXISTING_DISPATCHER_BACKFILL_IDS)

    for (const id of existingDispatcherIds) {
      expect(registeredIds.has(id)).toBe(true)
    }
  })

  it('has no duplicate ids', () => {
    const ids = BACKFILL_REGISTRY.map(b => b.id)
    const uniqueIds = new Set(ids)
    expect(uniqueIds.size).toBe(ids.length)
  })

  it('every entry has non-empty source table metadata without duplicate values', () => {
    for (const entry of BACKFILL_REGISTRY) {
      expect(typeof entry.source_table).toBe('string')
      expect(entry.source_table.length).toBeGreaterThan(0)
      const sourceTables = parseSourceTables(entry.source_table)
      expect(sourceTables.length).toBeGreaterThan(0)
      expect(new Set(sourceTables).size).toBe(sourceTables.length)
    }
  })

  it('source_table values are real Postgres tables or allowlisted external sources', async () => {
    const tableNames = await getPublicBaseTableNamesForTest()

    expect(
      BACKFILL_REGISTRY.flatMap(entry =>
        parseSourceTables(entry.source_table).flatMap(sourceTable => {
          if (sourceTable.startsWith('external:')) {
            if (!ALLOWED_EXTERNAL_SOURCES.has(sourceTable)) {
              return [`${entry.id}: ${sourceTable} is not an allowlisted external source`]
            }
            return []
          }
          if (!tableNames.has(sourceTable)) return [`${entry.id}: ${sourceTable} is not a table`]
          return []
        }),
      ),
    ).toEqual([])
  })

  it('every entry has a non-empty id, queue_name, job_name, and description', () => {
    for (const entry of BACKFILL_REGISTRY) {
      expect(typeof entry.id).toBe('string')
      expect(entry.id.length).toBeGreaterThan(0)
      expect(typeof entry.queue_name).toBe('string')
      expect(entry.queue_name.length).toBeGreaterThan(0)
      expect(typeof entry.job_name).toBe('string')
      expect(entry.job_name.length).toBeGreaterThan(0)
      expect(typeof entry.description).toBe('string')
      expect(entry.description.length).toBeGreaterThan(0)
    }
  })

  it('has at least one entry', () => {
    expect(BACKFILL_REGISTRY.length).toBeGreaterThan(0)
  })

  it.each([
    ['activitypub-outbound-follows', 'follows'],
    ['activitypub-outbound-votes', 'votes'],
  ] as const)('starts the %s recovery backfill with its domain source', async (id, source) => {
    const entry = BACKFILL_REGISTRY.find(candidate => candidate.id === id)
    if (!entry) throw new Error(`${id} backfill missing`)
    const enqueued = await entry.trigger()
    const job = await readEnqueuedJob(activitypub, enqueued)
    onTestFinished(() => job.remove())
    expect(job).toMatchObject({
      name: 'activitypub.recoverOutboundDistribution',
      data: { source },
    })
  })

  it.each(['follows', 'votes'] as const)(
    'starts the outbound %s recovery from its scheduled operator trigger',
    async source => {
      const operatorTrigger = activitypubScheduledJobManifest.jobs
        .find(job => job.schedulerId === `activitypub-outbound-${source}-recovery`)
        ?.operatorSurfaces.find(surface => surface.kind === 'scheduled-jobs')?.trigger
      if (!operatorTrigger) throw new Error(`Expected ${source} scheduled operator trigger`)
      const enqueued = await operatorTrigger()
      const job = await readEnqueuedJob(activitypub, enqueued)
      onTestFinished(() => job.remove())
      expect(job).toMatchObject({
        name: 'activitypub.recoverOutboundDistribution',
        data: { source },
      })
    },
  )

  it('recovers relation tally pages even when saved user weights are unchanged', async () => {
    await triggerHeldVoteAggregationBackfill('relation-election-updates', job => {
      expect(job).toMatchObject({
        name: 'vote-aggregation.processRecalculateVoteWeightDispatcher',
        data: { replayElectionsOnly: true },
      })
    })
  })

  it.each([
    ['vote-weight-age-milestones', 'processVoteWeightAgeMilestones'],
    ['vote-weight-membership-expirations', 'processVoteWeightMembershipExpirations'],
    ['vote-weight-family-source-changes', 'processVoteWeightFamilySourceChanges'],
    ['vote-weight-dirty-markers', 'processVoteWeightDirtyMarkers'],
  ])('enqueues the %s backfill', async (id, jobName) => {
    await triggerHeldVoteAggregationBackfill(id, job => {
      expect(job).toMatchObject({ name: `vote-aggregation.${jobName}`, data: {} })
    })
  })
})

type AdmittedJob = NonNullable<Awaited<ReturnType<typeof background.getJob>>>

/**
 * Starts a vote-aggregation dispatcher backfill without letting its worker run it. A dispatcher
 * sweeps every user, membership and vote in the one shared database, so letting the shared worker
 * run it fans out election jobs for rows other test files own; those outlive this test and time out
 * the fork's per-test queue settle. The enqueue is the contract here, so the job is read, then
 * removed (a removed held job never runs) before the domain is released.
 */
async function triggerHeldVoteAggregationBackfill(
  id: string,
  assertJob: (job: AdmittedJob) => void,
): Promise<void> {
  const entry = BACKFILL_REGISTRY.find(candidate => candidate.id === id)
  if (!entry) throw new Error(`${id} backfill missing`)
  const release = holdBackgroundDomain('vote-aggregation')
  let job: { remove: () => Promise<unknown> } | undefined
  try {
    const enqueued = await withoutFlush(() => entry.trigger())
    if (isDeduplicatedEnqueue(enqueued)) return
    const admitted = await readEnqueuedJob(background, enqueued)
    job = admitted
    assertJob(admitted)
  } finally {
    try {
      await job?.remove()
    } finally {
      await release()
    }
  }
}

function parseSourceTables(sourceTable: string): string[] {
  return sourceTable.split(',').map(source => source.trim())
}
