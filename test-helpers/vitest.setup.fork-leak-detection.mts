/* oxlint-disable vitest/require-top-level-describe -- registered as a Vitest setupFile; the
   afterEach hook must observe every test in the project's fork to build an accurate per-fork
   growth baseline, so it cannot be wrapped in a describe block. */
import { afterAll, afterEach } from 'vitest'
import { appendFileSync } from 'node:fs'
import {
  getOrCreateQueue,
  settleRunnableQueueJobs,
  TestQueueFlushTimeoutError,
} from '@vouchington/worker-runtime/testing'
import {
  countResourcesByType,
  formatForkLeakDiagnostics,
  getForkLeakDetector,
  getRegisteredPoolMetrics,
  getRegisteredPoolSocketHandles,
  waitForForkLeakHandshakeSettle,
  waitForResourceCloseCallbacks,
} from '@vouchington/vitest/diagnostics'
import { createBunForkLeakDetector } from './bun-test/fork-leak-history.mts'
import { readBunForkResources } from './bun-test/fork-leak.mts'
import { trackBunSocketOwnership } from './bun-test/socket-history.mts'
import { settleSharedBackgroundJobs } from './shared-background-job-settlement.mts'
import { registerCurrentPsqlPoolMetrics } from '../backend/test-helpers/psql-pool-metrics.mts'

// Escape hatch for a run where the heuristic misfires — see docs/development/ci.md.
const detectionDisabled = process.env.VITEST_FORK_LEAK_DETECTION === 'off'
const detector =
  process.versions.bun && !detectionDisabled ? createBunForkLeakDetector() : getForkLeakDetector()
const socketHistory = process.versions.bun
  ? trackBunSocketOwnership(getRegisteredPoolSocketHandles)
  : undefined

const MAX_JOB_DATA_CHARS = 300

function truncate(text: string): string {
  return text.length > MAX_JOB_DATA_CHARS ? `${text.slice(0, MAX_JOB_DATA_CHARS)}...` : text
}

function describeJobData(data: unknown): string {
  try {
    return truncate(JSON.stringify(data) ?? String(data))
  } catch {
    return '[unserializable]'
  }
}

// Names the entity a stuck job works on (its data) and how often it already ran, so the failure
// points at the file that enqueued it.
function describePendingQueueJobs(
  queue: ReturnType<typeof getOrCreateQueue>,
  pendingJobIds: readonly string[],
): string {
  return pendingJobIds
    .map(id => {
      const record = queue.jobs.get(id)
      if (!record) return id
      const failure = record.failedReason ? ` failedReason=${truncate(record.failedReason)}` : ''
      return `${record.name}#${id}:${record.state} attemptsMade=${record.attemptsMade} data=${describeJobData(record.data)}${failure}`
    })
    .join(', ')
}

const SHARED_SETUP_QUEUES = ['background', 'bloom-filters'] as const

async function settleSetupQueue(queue: ReturnType<typeof getOrCreateQueue>): Promise<void> {
  try {
    await settleRunnableQueueJobs(queue)
  } catch (err) {
    if (!(err instanceof TestQueueFlushTimeoutError)) throw err
    const jobs = describePendingQueueJobs(queue, err.pendingJobIds)
    throw new Error(`${err.message} [jobs ${jobs}]`, { cause: err })
  }
}

async function settleAllSetupQueues(getCurrentQueue: typeof getOrCreateQueue): Promise<void> {
  await Promise.all(
    SHARED_SETUP_QUEUES.map(async queueName => {
      const setupQueue = getOrCreateQueue(queueName)
      const currentQueue = getCurrentQueue(queueName)
      await settleSetupQueue(setupQueue)
      if (currentQueue !== setupQueue) {
        await settleSetupQueue(currentQueue)
      }
    }),
  )
}

async function drainAndSettleSetupQueue(queue: ReturnType<typeof getOrCreateQueue>): Promise<void> {
  await queue.drain(true)
  await settleSetupQueue(queue)
  await queue.drain(true)
}

const positions = new Map<string, number>()
afterEach(async ({ task }) => {
  if (detectionDisabled) return

  // The worker setup owns these queues, but vi.resetModules() can give a test another module-local
  // queue registry. Wait for both the setup workers and that test's current queues.
  // Delayed and suspended jobs remain parked.
  const { getOrCreateQueue: getCurrentQueue } = await import('@vouchington/worker-runtime/testing')
  await settleAllSetupQueues(getCurrentQueue)

  // Let pending handle-close callbacks run before snapshotting, so a socket already being
  // closed by the test's own cleanup doesn't read as newly elevated. setImmediate (check phase)
  // runs before close callbacks (close-callbacks phase) in the same loop iteration; setTimeout
  // schedules into the next iteration, after this iteration's close callbacks have all run.
  await waitForResourceCloseCallbacks()
  // Runnable shared-worker jobs check out pool clients. Count sockets only after they finish;
  // a client still checked out then is still growth. Parked jobs are not waited on.
  if (await settleSharedBackgroundJobs()) await waitForResourceCloseCallbacks()
  // Tests can replace the runtime module graph with vi.resetModules().
  await registerCurrentPsqlPoolMetrics()
  // Collapse only registered PostgreSQL pool handshakes into the checkpoint
  // that observes them. Unmatched socket growth remains visible to the detector.
  const settlement = await waitForForkLeakHandshakeSettle({
    readResources: process.versions.bun
      ? readBunForkResources
      : () => process.getActiveResourcesInfo(),
    readPoolMetrics: getRegisteredPoolMetrics,
    readPoolSocketHandles: socketHistory?.sample ?? getRegisteredPoolSocketHandles,
    waitForTurn: waitForResourceCloseCallbacks,
  })

  // The detector's evidence windows are test checkpoints. Handshake turns are
  // diagnostic history within this test and must not advance those windows.
  const checkpoint = settlement.coalesced ? settlement.snapshot : settlement.detectorSnapshot
  socketHistory?.checkpoint(checkpoint.tcpSockets, checkpoint.poolMetrics)
  const counts = countResourcesByType(checkpoint.resources)
  if (socketHistory) {
    const file = task.file.filepath.split('/').at(-1)!
    const position = (positions.get(file) ?? 0) + 1
    positions.set(file, position)
    const observe = (file === 'upsert.follow-vouch.test.mts' && position === 6) ||
      (file === 'territorial-claimant-request-contract.test.mts' && position === 1)
    const followUp = observe ? await socketHistory.followUp(getRegisteredPoolMetrics) : undefined
    appendFileSync(process.env.GITHUB_WORKSPACE + '/replay57.jsonl', JSON.stringify({
      file, position, max: process.env.PG_TEST_POOL_MAX ?? 'default', pools: checkpoint.poolMetrics, history: socketHistory.describe(), followUp,
    }) + '\n')
  }
  const findings = detector.record(counts, task.file.filepath).map(verdict => ({
    verdict,
    counts,
    poolMetrics: checkpoint.poolMetrics,
    observations: settlement.observations,
  }))
  if (findings.length > 0) {
    const followUp =
      socketHistory && findings.some(({ verdict }) => verdict.type === 'TCPSocketWrap')
        ? await socketHistory.followUp(getRegisteredPoolMetrics)
        : undefined
    throw new Error(
      findings
        .map(
          ({ verdict, counts: findingCounts, poolMetrics, observations }) =>
            `${formatForkLeakDiagnostics(verdict, findingCounts, poolMetrics, {
              poolMetricsLabel: 'PostgreSQL pool metrics:',
            })}\nTCP handshake observations: ${observations
              .map(
                ({ connectWraps, tcpSockets }) =>
                  `ConnectWrap=${connectWraps}/TCPSocketWrap=${tcpSockets}`,
              )
              .join(' -> ')}`,
        )
        .join('\n\n') +
        (socketHistory ? `\n${socketHistory.describe()}` : '') +
        (followUp ? `\n${followUp}` : ''),
    )
  }
})

// Election vote-stats jobs (background) and blocklist bloom rebuilds (bloom-filters) are enqueued
// with real delays and the per-test settle skips delayed jobs, so a delayed job would otherwise
// come due during a later file in this fork. Drop what this file left parked, settle any active
// processor, and drop any follow-up it enqueued before the next file starts.
export async function drainFileQueues() {
  const { getOrCreateQueue: getCurrentQueue } = await import('@vouchington/worker-runtime/testing')
  await Promise.all(
    SHARED_SETUP_QUEUES.map(async queueName => {
      const setupQueue = getOrCreateQueue(queueName)
      const currentQueue = getCurrentQueue(queueName)
      await drainAndSettleSetupQueue(setupQueue)
      if (currentQueue !== setupQueue) await drainAndSettleSetupQueue(currentQueue)
    }),
  )
}

// The shared guard always drains between files, even with the leak heuristic off.
if (!detectionDisabled) afterAll(drainFileQueues)
