import { modelRoutingConfig } from '@services/ai-usage/model-routing-config'
import { createVertexHttpFixture } from '@voucha/test-helpers/vertex-http'
import { geminiTextConfig } from '@services/ai-usage/gemini-config'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { describe, expect, it, onTestFinished, vi } from 'vitest'
import type { AgentToolTurnCaller } from '@agents/_shared'
import { createAutotaggerAgentRunAdapter } from '@services/autotagger'
import { completeClassifierRun } from '@services/classifier-runs'
import {
  makeToolTurnResult,
  TEST_MODEL_SELECTION,
  TEST_OPENAI_SELECTION,
} from '@voucha/test-helpers/agents/model-call-result'
import {
  AUTOTAGGER_AGENT_SLUG,
  claimAutotaggerAgentLease,
  completeTaggingRunForTest,
  followTopicAsReader,
  removeCapturedTopicsForTest,
} from '@voucha/test-helpers/data-stores/psql/classifier-runs/autotagger-agent-fixture'
import {
  createAutotaggerFeedItemFixture,
  createAutotaggerPostFixture,
} from '@voucha/test-helpers/data-stores/psql/classifier-runs/autotagger-fixture'
import { getSubjectClassifierRunFacts } from '@voucha/test-helpers/data-stores/psql/classifier-runs/run-facts'
import { readSubjectTopicRelationFacts } from '@voucha/test-helpers/data-stores/psql/classifier-runs/subject-topic-relations'
import { listAiUsageRecordsForClassifierRun } from '@voucha/test-helpers/entities/ai-usage'
import { executeAutotaggerAgentRun } from './agent-run.mts'

const adapter = createAutotaggerAgentRunAdapter()
const signal = new AbortController().signal

type Create = typeof createAutotaggerPostFixture | typeof createAutotaggerFeedItemFixture

/**
 * A subject with three topics, each followed by a paying member, whose first stage tagged the
 * first one, and the reasoning run leased for it: so it may ask about the other two (plus whatever
 * other followed topics other tests left in the shared database).
 */
async function leasedAgentRun(create: Create = createAutotaggerPostFixture) {
  const fixture = await create({ topicCount: 3 })
  await Promise.all(fixture.topics.map(topic => followTopicAsReader(topic.id)))
  const [applied, accepted, rejected] = fixture.topics as [
    (typeof fixture.topics)[number],
    (typeof fixture.topics)[number],
    (typeof fixture.topics)[number],
  ]
  await completeTaggingRunForTest(fixture, { [applied.id]: 0.9 })
  const lease = await claimAutotaggerAgentLease(fixture.subject)
  return { fixture, applied, accepted, rejected, lease }
}

/** A caller that submits `ids` on every turn it is called. */
function submitting(...ids: string[]) {
  return vi.fn<AgentToolTurnCaller>(() =>
    Promise.resolve(makeToolTurnResult([{ name: 'submit_topics', input: { topic_ids: ids } }])),
  )
}

const dependencies = (callTurn: AgentToolTurnCaller) => ({
  callTurn,
  search: () => Promise.resolve([]),
  bounds: { maxTurns: 4, maxToolCalls: 2, maxOutputTokens: 10_000 },
})

describe.each([
  ['post', createAutotaggerPostFixture],
  ['RSS feed item', createAutotaggerFeedItemFixture],
] as const)('executeAutotaggerAgentRun for a %s (real PG)', (_name, create) => {
  it('releases the first turn for deferral when Gemini rate limits the request', async () => {
    onTestFinished(overrideDynamicConfigFieldsForTest(geminiTextConfig, { enabled: true }))
    const { fixture, lease } = await leasedAgentRun(create)
    const configuration = {
      ...lease.resolved.configuration,
      selection: { provider: 'gemini', model: 'gemini-3.5-flash' } as const,
    }
    const vertex = createVertexHttpFixture()
    vertex.agent
      .get('https://aiplatform.us.rep.googleapis.com')
      .intercept({ method: 'POST', path: /gemini-3\.5-flash:generateContent$/ })
      .reply(429, {}, { headers: { 'retry-after': '3' } })
    await expect(
      vertex.run(() =>
        executeAutotaggerAgentRun({
          adapter,
          lease: { ...lease, resolved: { ...lease.resolved, configuration } },
          maxAttempts: 3,
          signal,
        }),
      ),
    ).rejects.toMatchObject({ code: 'rate-limited', retryAfterMs: 3000 })
    const [facts] = await getSubjectClassifierRunFacts(fixture.subject, AUTOTAGGER_AGENT_SLUG)
    expect(facts).toMatchObject({
      provider_attempts_started: 1,
      terminal_failure_kind: null,
      lease_token: null,
      outcomes_persisted_at: null,
    })
    expect(await listAiUsageRecordsForClassifierRun(lease.runId)).toHaveLength(0)
    const retry = await claimAutotaggerAgentLease(fixture.subject)
    expect(retry.runId).toBe(lease.runId)
  })

  it('offers only the topics the first stage did not apply, reserves one attempt and replays without a second call', async () => {
    await modelRoutingConfig.waitForInitialization()
    onTestFinished(
      overrideDynamicConfigFieldsForTest(modelRoutingConfig, {
        autotagger_agent_model_class: 'openai/luna',
        autotagger_agent_model_version: '6',
      }),
    )
    const { applied, accepted, rejected, lease } = await leasedAgentRun(create)
    const callTurn = vi.fn<AgentToolTurnCaller>(() =>
      Promise.resolve(
        makeToolTurnResult(
          [{ name: 'submit_topics', input: { topic_ids: [] } }],
          TEST_OPENAI_SELECTION,
        ),
      ),
    )
    const input = { adapter, lease, maxAttempts: 3, signal }

    await expect(executeAutotaggerAgentRun(input, dependencies(callTurn))).resolves.toBe(
      'persisted',
    )
    await expect(executeAutotaggerAgentRun(input, dependencies(callTurn))).resolves.toBe('replay')

    expect(callTurn).toHaveBeenCalledTimes(1)
    expect(callTurn.mock.calls[0]![1]).toMatchObject({ selection: TEST_OPENAI_SELECTION })
    expect(callTurn.mock.calls[0]![0]).toMatchObject({
      instructions: lease.resolved.agent!.prompt,
      promptCacheKey: lease.resolved.configuration.promptVersionId,
    })
    const { messages, tools } = callTurn.mock.calls[0]![0]
    const first = JSON.stringify(messages[0])
    expect(first).toContain(accepted.id)
    expect(first).toContain(rejected.id)
    expect(first).not.toContain(applied.id)
    expect(tools.map(tool => tool.name)).toEqual(['lookup_candidate_topics', 'submit_topics'])
    expect(lease.capturedTopicIds).toEqual(expect.arrayContaining([accepted.id, rejected.id]))
    expect(await getSubjectClassifierRunFacts(lease.subject, AUTOTAGGER_AGENT_SLUG)).toMatchObject([
      {
        decision_batch_id: null,
        prompt_version_id: lease.resolved.configuration.promptVersionId,
        resolved_provider: TEST_OPENAI_SELECTION.provider,
        resolved_model: TEST_OPENAI_SELECTION.model,
        provider_attempts_started: 1,
        outcomes_persisted_at: expect.any(Date),
      },
    ])
  })

  it('adds only the topics it reports, leaving the first stage’s tags and votes as they were', async () => {
    const { fixture, applied, accepted, rejected, lease } = await leasedAgentRun(create)
    const before = await readSubjectTopicRelationFacts(fixture.subject)
    const callTurn = submitting(accepted.id)
    await executeAutotaggerAgentRun(
      { adapter, lease, maxAttempts: 3, signal },
      dependencies(callTurn),
    )

    const completed = await completeClassifierRun(adapter, lease)
    const replay = await completeClassifierRun(adapter, lease)

    expect(completed).toEqual({ kind: 'completed', effects: { addedTopicIds: [accepted.id] } })
    expect(replay).toEqual({ kind: 'replay' })
    const after = await readSubjectTopicRelationFacts(fixture.subject)
    expect(after.find(fact => fact.topicId === applied.id)).toEqual(
      before.find(fact => fact.topicId === applied.id),
    )
    expect(after.find(fact => fact.topicId === accepted.id)?.votes).toEqual([
      { userId: lease.resolved.actorId, score: 1 },
    ])
    expect(after.some(fact => fact.topicId === rejected.id)).toBe(false)
    expect(after).toHaveLength(2)
  })

  it('bills every turn to the run in the ledger, under its own workload', async () => {
    const { accepted, lease } = await leasedAgentRun(create)
    const callTurn = vi
      .fn<AgentToolTurnCaller>()
      .mockResolvedValueOnce(
        makeToolTurnResult([{ name: 'lookup_candidate_topics', input: { query: 'x' } }]),
      )
      .mockResolvedValueOnce(
        makeToolTurnResult([{ name: 'submit_topics', input: { topic_ids: [accepted.id] } }]),
      )
    await executeAutotaggerAgentRun(
      { adapter, lease, maxAttempts: 3, signal },
      dependencies(callTurn),
    )

    const attribution = {
      classifier_run_identity_id: lease.runId,
      agent_slug: AUTOTAGGER_AGENT_SLUG,
      prompt_version_id: lease.resolved.configuration.promptVersionId,
      resolved_model: TEST_MODEL_SELECTION.model,
    }
    expect(await listAiUsageRecordsForClassifierRun(lease.runId)).toMatchObject([
      attribution,
      attribution,
    ])
    expect(await getSubjectClassifierRunFacts(lease.subject, AUTOTAGGER_AGENT_SLUG)).toMatchObject([
      { provider_attempts_started: 1 },
    ])
  })

  it('is stale, with no model call and no attempt reserved, once the content has moved on', async () => {
    const { fixture, lease } = await leasedAgentRun(create)
    const callTurn = submitting()
    const moved = { ...lease, inputSha256: Buffer.alloc(32, 1) }

    await expect(
      executeAutotaggerAgentRun(
        { adapter, lease: moved, maxAttempts: 3, signal },
        dependencies(callTurn),
      ),
    ).resolves.toBe('stale')

    expect(callTurn).not.toHaveBeenCalled()
    expect(
      await getSubjectClassifierRunFacts(fixture.subject, AUTOTAGGER_AGENT_SLUG),
    ).toMatchObject([{ provider_attempts_started: 0, outcomes_persisted_at: null }])
  })

  it('persists no facts and calls no model when every captured topic was removed', async () => {
    const { lease } = await leasedAgentRun(create)
    await removeCapturedTopicsForTest(lease.runId)
    const callTurn = submitting()
    const input = { adapter, lease: { ...lease, capturedTopicIds: [] }, maxAttempts: 3, signal }

    await expect(executeAutotaggerAgentRun(input, dependencies(callTurn))).resolves.toBe(
      'persisted',
    )

    expect(callTurn).not.toHaveBeenCalled()
    await expect(completeClassifierRun(adapter, input.lease)).resolves.toEqual({
      kind: 'completed',
      effects: { addedTopicIds: [] },
    })
  })
})
