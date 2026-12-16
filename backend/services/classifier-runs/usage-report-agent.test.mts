import { acquireTestAiUsageDateReservation } from '@voucha/test-helpers'
import {
  claimAutotaggerAgentLease,
  completeTaggingRunForTest,
  followTopicAsReader,
} from '@voucha/test-helpers/data-stores/psql/classifier-runs/autotagger-agent-fixture'
import { createAutotaggerPostFixture } from '@voucha/test-helpers/data-stores/psql/classifier-runs/autotagger-fixture'
import { windowAroundNow } from '@voucha/test-helpers/data-stores/psql/classifier-runs/usage-report-fixture'
import { insertTestAiUsageRecord } from '@voucha/test-helpers/entities/ai-usage'
import { describe, expect, it, onTestFinished } from 'vitest'
import { readClassifierUsageReport } from './usage-report.mts'

async function leasedAgentRun() {
  const fixture = await createAutotaggerPostFixture({ topicCount: 2 })
  await Promise.all(fixture.topics.map(topic => followTopicAsReader(topic.id)))
  await completeTaggingRunForTest(fixture)
  return { fixture, lease: await claimAutotaggerAgentLease(fixture.subject) }
}

async function reportOf(runId: string) {
  const report = await readClassifierUsageReport(windowAroundNow())
  const run = report.runs.find(candidate => candidate.runId === runId)
  if (!run) throw new Error('The agent run is missing from the report')
  return { report, run }
}

describe('classifier usage report: agent runs (real PG)', () => {
  it('groups billed turns by the prompt revision and model the agent reserved', async () => {
    const { fixture, lease } = await leasedAgentRun()
    const reservation = await acquireTestAiUsageDateReservation({ notBefore: new Date() })
    onTestFinished(() => reservation.release())
    for (const outputTokens of [30, 40, 50]) {
      await insertTestAiUsageRecord(reservation, {
        classifierRunId: lease.runId,
        postId: fixture.post.id,
        agentSlug: 'autotagger-agent',
        provider: 'anthropic',
        transport: 'direct',
        model: 'claude-haiku-5-5',
        serviceTier: 'standard',
        outputTokens,
      })
    }

    const { report, run } = await reportOf(lease.runId)

    expect(run).toMatchObject({
      classifier: 'autotagger-agent',
      primitive: 'agent',
      batchId: null,
      promptVersionId: lease.resolved.configuration.promptVersionId,
      provider: 'anthropic',
      model: 'claude-haiku-5-5',
      providerCalls: 3,
      outputTokens: 120,
      candidateCount: 0,
    })
    expect(
      report.groups.find(
        group =>
          group.classifier === 'autotagger-agent' &&
          group.provider === 'anthropic' &&
          group.model === 'claude-haiku-5-5',
      ),
    ).toMatchObject({
      providerCalls: expect.any(Number),
      promptVersionId: lease.resolved.configuration.promptVersionId,
    })
    expect(report.efficiency.find(row => row.classifier === 'autotagger-agent')).toMatchObject({
      agentRuns: expect.any(Number),
      maxProviderCallsPerRun: 0,
      runsOverOneCall: 0,
    })
  })

  it('retains the prompt revision and resolved model before the agent bills a turn', async () => {
    const { lease } = await leasedAgentRun()

    const { run } = await reportOf(lease.runId)

    expect(run).toMatchObject({
      promptVersionId: lease.resolved.configuration.promptVersionId,
      provider: lease.resolved.configuration.selection.provider,
      model: lease.resolved.configuration.selection.model,
      providerCalls: 0,
    })
  })
})
