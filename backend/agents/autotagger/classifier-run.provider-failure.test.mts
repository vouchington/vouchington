import { geminiOutage } from '@voucha/test-helpers/agents/classifiers/gemini'
import { readSubjectTopicRelationFacts } from '@voucha/test-helpers/data-stores/psql/classifier-runs/subject-topic-relations'
import { withReservedAiUsageDay } from '@voucha/test-helpers/with-reserved-ai-usage-day'
import { it, expect, describe } from 'vitest'
import { createAutotaggerRunAdapter } from '@services/autotagger'
import { claimClassifierRun } from '@services/classifier-runs'
import { describeClassifierProviderFailures } from '@voucha/test-helpers/classifier-provider-failure-tests'
import {
  claimAutotaggerLease,
  createAutotaggerPostFixture,
  TAGGING_CLASSIFIER_SLUG,
} from '@voucha/test-helpers/data-stores/psql/classifier-runs/autotagger-fixture'
import { getSubjectClassifierRunFacts } from '@voucha/test-helpers/data-stores/psql/classifier-runs/run-facts'
import { createAutotaggerClient } from './classifier-run-client.mts'
import { executeAutotaggerRun } from './classifier-run.mts'
import { OPENAI_DECISION_SELECTION } from '@voucha/test-helpers/agents/classifiers/fixtures'

const adapter = createAutotaggerRunAdapter()

describe('autotagger provider failures (real receipts, real client)', () => {
  it.each([true, false])(
    'leaves tags and votes unchanged when Gemini fails (enabled %s)',
    async enabled => {
      await withReservedAiUsageDay(1_000_000, async () => {
        const { selection, options, expectFailure, expectDisabled } = await geminiOutage(enabled)
        const fixture = await createAutotaggerPostFixture({ topicCount: 1 })
        const lease = await claimAutotaggerLease(fixture)
        const before = await readSubjectTopicRelationFacts(fixture.subject)
        const call = executeAutotaggerRun(
          { adapter, lease, maxAttempts: 3, signal: AbortSignal.timeout(30000) },
          {
            createClient: hooks =>
              createAutotaggerClient({ ...hooks, selection, postId: fixture.post.id }, options),
          },
        )
        if (enabled) await expectFailure(call)
        else await expectDisabled(call)
        expect(await getSubjectClassifierRunFacts(fixture.subject)).toMatchObject([
          {
            provider_attempts_started: enabled ? 1 : 0,
            lease_token: null,
            outcomes_persisted_at: null,
          },
        ])
        expect(await readSubjectTopicRelationFacts(fixture.subject)).toEqual(before)
      })
    },
  )

  describeClassifierProviderFailures({
    slug: TAGGING_CLASSIFIER_SLUG,
    async prepare() {
      const fixture = await createAutotaggerPostFixture()
      let lease = await claimAutotaggerLease(fixture)
      const { runId } = lease
      return {
        runId,
        execute: (fetch, { maxAttempts = 3, apiKey } = {}) =>
          executeAutotaggerRun(
            { adapter, lease, maxAttempts, signal: AbortSignal.timeout(30_000) },
            {
              createClient: hooks =>
                createAutotaggerClient(
                  {
                    postId: fixture.post.id,
                    selection: OPENAI_DECISION_SELECTION,
                    classifierRunId: hooks.classifierRunId,
                    beforeAttempt: hooks.beforeAttempt,
                  },
                  { fetch, apiKey: apiKey ?? 'test-key' },
                ),
            },
          ),
        claim: async () => {
          const claim = await claimClassifierRun(adapter, {
            runId,
            subject: lease.subject,
            inputSha256: lease.inputSha256,
            configurationSha256: lease.resolved.configurationSha256,
            leaseSeconds: 60,
          })
          if (claim.kind === 'claimed') lease = claim.lease
          return claim.kind
        },
        facts: async () => (await getSubjectClassifierRunFacts(fixture.subject))[0]!,
      }
    },
  })
})
