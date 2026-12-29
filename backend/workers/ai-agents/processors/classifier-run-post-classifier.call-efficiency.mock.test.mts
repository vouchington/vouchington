import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { setPostClassifierToggleForTest } from '@voucha/test-helpers/entities/post-classifier-toggles'
import { POST_CLASSIFIER_SYSTEM_USERNAME } from '@voucha/types/entities/post-classifier'
import { installEfficiencyProvider } from '@voucha/test-helpers/classifier-call-efficiency-provider'
import { postClassifierEfficiencyDriver } from '@voucha/test-helpers/classifier-call-efficiency-driver-post-classifier'
import {
  deliverRun,
  efficiencyWindow,
  reportedContentVersion,
  reserveSeededRun,
} from '@voucha/test-helpers/classifier-call-efficiency-run'
import { describeClassifierCallEfficiency } from '@voucha/test-helpers/classifier-call-efficiency-tests'
import {
  getSubjectClassifierRunFacts,
  getSubjectClassifierRunRequestFacts,
} from '@voucha/test-helpers/data-stores/psql/classifier-runs/run-facts'
import {
  createApprovedClassifierPost,
  initializePostClassifierExecutionTests,
  reseedPostClassifierForTest,
} from '@voucha/test-helpers/data-stores/psql/post-classifier/execution'
import { listAiUsageRecordsForClassifierRun } from '@voucha/test-helpers/entities/ai-usage'
import {
  releaseCurrentClassifierUsage,
  withCurrentClassifierUsage,
} from '@voucha/test-helpers/classifier-current-usage'
import { fetchStructuredDecisionProvider } from '@modules/structured-decisions/transport'
import {
  runBeforePostgresStatementForTest,
  TestPostgresDeadlock,
} from '@voucha/test-helpers/injected-failures'

vi.mock<typeof import('@modules/structured-decisions/transport')>(
  import('@modules/structured-decisions/transport'),
  async original => ({
    ...(await original()),
    fetchStructuredDecisionProvider: vi.fn<typeof fetchStructuredDecisionProvider>(),
  }),
)

describeClassifierCallEfficiency(postClassifierEfficiencyDriver)

describe('C5 post classifier call efficiency (real PG, deterministic provider)', () => {
  let release: (() => Promise<void>) | undefined
  beforeAll(async () => {
    release = await initializePostClassifierExecutionTests()
  })
  beforeEach(() => {
    vi.stubEnv('GEMINI_API_KEY', 'test-provider-key')
  })
  afterEach(() => {
    releaseCurrentClassifierUsage()
    vi.unstubAllEnvs()
    vi.mocked(fetchStructuredDecisionProvider).mockReset()
  })
  afterAll(async () => release?.())

  it('bills a changed enabled-question configuration once at the same content identity', async () => {
    const provider = installEfficiencyProvider()
    const window = efficiencyWindow()
    const { community, post, inputSha256 } = await createApprovedClassifierPost(['self-promotion'])
    const seed = { subject: { postId: post.id, rssFeedItemId: null }, inputSha256 } as const
    await withCurrentClassifierUsage(async trackRunId => {
      const first = await reserveSeededRun(POST_CLASSIFIER_SYSTEM_USERNAME, seed)
      trackRunId(first.runId)
      expect(await deliverRun(POST_CLASSIFIER_SYSTEM_USERNAME, first)).toBe('completed')
      await setPostClassifierToggleForTest(community.id, 'politics-averse', true)
      const second = await reserveSeededRun(POST_CLASSIFIER_SYSTEM_USERNAME, seed)
      trackRunId(second.runId)
      expect(second.runId).not.toBe(first.runId)
      expect(second.configurationSha256.equals(first.configurationSha256)).toBe(false)
      expect(await deliverRun(POST_CLASSIFIER_SYSTEM_USERNAME, second)).toBe('completed')
      expect(provider.requests).toHaveLength(2)
      expect(provider.requests[0]).toHaveLength(1)
      expect(provider.requests[1]).toHaveLength(2)
      expect(await listAiUsageRecordsForClassifierRun(first.runId)).toHaveLength(1)
      expect(await listAiUsageRecordsForClassifierRun(second.runId)).toHaveLength(1)
      expect(
        await getSubjectClassifierRunFacts(seed.subject, POST_CLASSIFIER_SYSTEM_USERNAME),
      ).toMatchObject([
        { id: first.runId, provider_attempts_started: 1 },
        { id: second.runId, provider_attempts_started: 1 },
      ])
      expect(
        await getSubjectClassifierRunRequestFacts(seed.subject, POST_CLASSIFIER_SYSTEM_USERNAME),
      ).toMatchObject([{ run_identity_id: second.runId, run_settled_at: expect.any(Date) }])
      const { version, runs } = await reportedContentVersion(
        window,
        POST_CLASSIFIER_SYSTEM_USERNAME,
        seed,
      )
      expect(runs).toHaveLength(2)
      expect(version).toMatchObject({
        runs: 2,
        billedRuns: 2,
        reclassifications: 1,
        providerCalls: 2,
        attemptsStarted: 2,
        maxProviderCallsPerRun: 1,
        runsOverOneCall: 0,
        costMicrounits: '4000',
      })
    })
  })

  it('persists the paid response after a database deadlock without calling the provider again', async () => {
    installEfficiencyProvider()
    const { post, inputSha256 } = await createApprovedClassifierPost()
    const seed = { subject: { postId: post.id, rssFeedItemId: null }, inputSha256 } as const
    try {
      await withCurrentClassifierUsage(async trackRunId => {
        const run = await reserveSeededRun(POST_CLASSIFIER_SYSTEM_USERNAME, seed)
        trackRunId(run.runId)
        let deadlocked = false
        const restore = runBeforePostgresStatementForTest(
          'persistClassifierRunOutcomes',
          async () => {
            deadlocked = true
            throw new TestPostgresDeadlock('Injected classifier outcome persistence deadlock')
          },
        )
        try {
          expect(await deliverRun(POST_CLASSIFIER_SYSTEM_USERNAME, run)).toBe('completed')
        } finally {
          restore()
        }
        expect(deadlocked).toBe(true)
        expect(fetchStructuredDecisionProvider).toHaveBeenCalledTimes(1)
        expect(
          await getSubjectClassifierRunFacts(seed.subject, POST_CLASSIFIER_SYSTEM_USERNAME),
        ).toMatchObject([{ provider_attempts_started: 1, outcomes_persisted_at: expect.any(Date) }])
        const [[url, init]] = vi.mocked(fetchStructuredDecisionProvider).mock.calls
        expect(url).toContain('generativelanguage.googleapis.com')
        expect(JSON.stringify(init?.body)).toContain('gemini-decision-2')
      })
    } finally {
      await reseedPostClassifierForTest()
    }
  })
})
