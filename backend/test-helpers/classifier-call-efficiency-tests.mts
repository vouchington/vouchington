import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { fetchStructuredDecisionProvider } from '../modules/structured-decisions/transport.mts'
import {
  releaseCurrentClassifierUsage,
  withCurrentClassifierUsage,
} from './classifier-current-usage.mts'
import { installEfficiencyProvider } from './classifier-call-efficiency-provider.mts'
import {
  deliverRun,
  efficiencyWindow,
  ONE_BILLED_CALL,
  reportedContentVersion,
  reserveSeededRun,
  reserveSeededRunOutcome,
  type EfficiencyDriver,
  type EfficiencySeed,
} from './classifier-call-efficiency-run.mts'
import {
  expireClassifierRunLeaseForTest,
  getSubjectClassifierRunFacts,
} from './data-stores/psql/classifier-runs/run-facts.mts'
import { listAiUsageRecordsForClassifierRun } from './entities/ai-usage.mts'

function resetEfficiencyFixture() {
  releaseCurrentClassifierUsage()
  vi.unstubAllEnvs()
  vi.mocked(fetchStructuredDecisionProvider).mockReset()
}

/**
 * The D3 call-efficiency scenarios the four scopes #223 names share (C5, C6, C8 and C9). Each
 * asserts the provider's own request count and the ledger rows as well as what the C12 usage
 * report says, so a report that miscounted could not pass them. C7, the reasoning pass, is not one
 * of the four: it runs the same `executeTopicRun` as C6, which this suite covers through C6, and
 * its own worker test proves one billed call, replay and the attempt cap. Each scenario uses the
 * current clock for PostgreSQL receipts, ledger rows and reports, then cleans only its own run's
 * ledger rows after all assertions settle.
 */
export function describeClassifierCallEfficiency(driver: EfficiencyDriver): void {
  const [fewer] = driver.fanOuts
  const factsOf = (seed: EfficiencySeed) => getSubjectClassifierRunFacts(seed.subject, driver.slug)
  const reportOf = (window: ReturnType<typeof efficiencyWindow>, seed: EfficiencySeed) =>
    reportedContentVersion(window, driver.slug, seed)

  describe(`${driver.scope} call efficiency (real PG, deterministic provider)`, () => {
    let release: (() => Promise<void>) | undefined
    beforeAll(async () => {
      release = await driver.initialize?.()
    })
    beforeEach(() => {
      vi.stubEnv('GEMINI_API_KEY', 'test-provider-key')
    })
    afterEach(resetEfficiencyFixture)
    afterAll(async () => release?.())

    it.each(driver.fanOuts)(
      'bills one call for a content version with %i candidates',
      async fanOut => {
        const started = Promise.withResolvers<void>()
        const response = Promise.withResolvers<void>()
        const provider = installEfficiencyProvider({
          beforeResponse: async () => {
            started.resolve()
            await response.promise
          },
        })
        const window = efficiencyWindow()
        const seed = await driver.seed(fanOut)
        await withCurrentClassifierUsage(async trackRunId => {
          const run = await reserveSeededRun(driver.slug, seed)
          trackRunId(run.runId)
          const delivery = deliverRun(driver.slug, run)
          let outcome: PromiseSettledResult<void>
          try {
            await Promise.race([
              started.promise,
              delivery.then(() => {
                throw new Error('Run completed before reaching the provider')
              }),
            ])
            vi.setSystemTime(Date.now() + 250)
            outcome = { status: 'fulfilled', value: undefined }
          } catch (err) {
            outcome = { status: 'rejected', reason: err }
          }
          response.resolve()
          const [delivered] = await Promise.allSettled([delivery])
          const errors = [outcome, delivered].flatMap(result =>
            result.status === 'rejected' ? [result.reason] : [],
          )
          if (errors.length === 1 || (errors.length === 2 && Object.is(errors[0], errors[1])))
            throw errors[0]
          if (errors.length > 1) throw new AggregateError(errors, 'Provider release and run failed')
          expect(delivered.status === 'fulfilled' && delivered.value).toBe('completed')

          expect(provider.requests).toHaveLength(1)
          expect(provider.requests[0]).toHaveLength(driver.questions(fanOut))
          expect(await listAiUsageRecordsForClassifierRun(run.runId)).toHaveLength(1)
          expect(await factsOf(seed)).toMatchObject([{ provider_attempts_started: 1 }])
          const { version, runs } = await reportOf(window, seed)
          expect(runs).toHaveLength(1)
          expect(version).toMatchObject({ ...ONE_BILLED_CALL, attemptsStarted: 1 })
          expect(version?.latencyMsTotal).toBe(250)
        })
      },
    )

    it('never bills again for a lease expiring after persisting, a redelivery or a re-trigger', async () => {
      const provider = installEfficiencyProvider()
      const window = efficiencyWindow()
      const seed = await driver.seed(fewer)
      await withCurrentClassifierUsage(async trackRunId => {
        const run = await reserveSeededRun(driver.slug, seed)
        trackRunId(run.runId)
        expect(await driver.executeWithoutCompleting(run)).toBe('persisted')
        await expireClassifierRunLeaseForTest(run.runId)
        expect(await deliverRun(driver.slug, run)).toBe('completed')
        const applied = await seed.effects()

        expect(await deliverRun(driver.slug, run)).toBe('replay')
        const again = await reserveSeededRunOutcome(driver.slug, seed)
        const replay = again.kind === 'reserved' ? await deliverRun(driver.slug, again.run) : null
        expect(again).toMatchObject(
          driver.completedRequestOutcome === 'no-work'
            ? { kind: 'no-work' }
            : { kind: 'reserved', run: { runId: run.runId } },
        )
        expect(replay).toBe(driver.completedRequestOutcome === 'no-work' ? null : 'replay')

        expect(provider.requests).toHaveLength(1)
        expect(await seed.effects()).toEqual(applied)
        expect(await listAiUsageRecordsForClassifierRun(run.runId)).toHaveLength(1)
        const { version } = await reportOf(window, seed)
        expect(version).toMatchObject({ ...ONE_BILLED_CALL, attemptsStarted: 1 })
      })
    })

    it('bills only the answered call when an earlier attempt was refused', async () => {
      const provider = installEfficiencyProvider()
      provider.refuseNext(1)
      const window = efficiencyWindow()
      const seed = await driver.seed(fewer)
      await withCurrentClassifierUsage(async trackRunId => {
        const run = await reserveSeededRun(driver.slug, seed)
        trackRunId(run.runId)
        await expect(deliverRun(driver.slug, run)).rejects.toMatchObject({
          status: 503,
          retryClass: 'transient',
        })
        expect(await deliverRun(driver.slug, run)).toBe('completed')

        expect(provider.requests).toHaveLength(2)
        expect(provider.billedResponseIds).toHaveLength(1)
        expect(await listAiUsageRecordsForClassifierRun(run.runId)).toHaveLength(1)
        expect(await factsOf(seed)).toMatchObject([{ provider_attempts_started: 2 }])
        const { version } = await reportOf(window, seed)
        expect(version).toMatchObject({
          ...ONE_BILLED_CALL,
          retries: 1,
          attemptsStarted: 2,
          attemptsWithoutRecordedResponse: 1,
        })
      })
    })
  })
}

/** Only embedding-derived C6/C9 candidates are outside the receipt configuration identity. */
export function describeClassifierLateCandidateReplay(driver: EfficiencyDriver): void {
  const [fewer] = driver.fanOuts
  const factsOf = (seed: EfficiencySeed) => getSubjectClassifierRunFacts(seed.subject, driver.slug)
  describe(`${driver.scope} call efficiency (real PG, deterministic provider)`, () => {
    let release: (() => Promise<void>) | undefined
    beforeAll(async () => {
      release = await driver.initialize?.()
    })
    beforeEach(() => vi.stubEnv('GEMINI_API_KEY', 'test-provider-key'))
    afterEach(resetEfficiencyFixture)
    afterAll(async () => release?.())
    it('asks nothing again when the candidate set changed after the run completed', async () => {
      const provider = installEfficiencyProvider()
      const seed = await driver.seed(fewer)
      await withCurrentClassifierUsage(async trackRunId => {
        const run = await reserveSeededRun(driver.slug, seed)
        trackRunId(run.runId)
        expect(await deliverRun(driver.slug, run)).toBe('completed')
        if (!seed.addCandidate) throw new Error('Late-candidate driver requires an actual mutation')
        await seed.addCandidate()

        const again = await reserveSeededRun(driver.slug, seed)
        expect(again.runId).toBe(run.runId)
        expect(await deliverRun(driver.slug, again)).toBe('replay')

        expect(provider.requests).toHaveLength(1)
        expect(await factsOf(seed)).toHaveLength(1)
      })
    })
  })
}
