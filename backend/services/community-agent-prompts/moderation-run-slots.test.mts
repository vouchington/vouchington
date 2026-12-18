import { describe, expect, it, onTestFinished } from 'vitest'
import {
  claimClassifierRun,
  reserveClassifierRun,
  startClassifierProviderAttempt,
} from '@services/classifier-runs'
import { claimCommunityClassifierSlot } from '@services/classifiers/community-slots'
import { moderatorEvalsConfig } from '@services/evals/moderator-evals-config'
import {
  createCommunityModerationFixture,
  requestCommunityModerationFixtureRun,
  reserveCommunityModerationFixtureRun,
} from '@voucha/test-helpers/data-stores/psql/classifier-runs/community-moderation-fixture'
import { sponsorCommunityModerationFixture } from '@voucha/test-helpers/data-stores/psql/classifier-runs/community-moderation-sponsorship'
import {
  getClassifierRunFacts,
  getClassifierRunRequestFacts,
} from '@voucha/test-helpers/data-stores/psql/classifier-runs/run-facts'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { createCommunityModerationRunAdapter } from './moderation-run-adapter.mts'

describe('community classifier dispatch', () => {
  const adapter = createCommunityModerationRunAdapter()

  it('settles a request without reserving a provider run for an unsponsored community', async () => {
    await moderatorEvalsConfig.waitForInitialization()
    const fixture = await createCommunityModerationFixture()
    onTestFinished(overrideDynamicConfigFieldsForTest(moderatorEvalsConfig, { enabled: true }))
    await requestCommunityModerationFixtureRun(fixture)
    await expect(reserveClassifierRun(adapter, fixture.subject)).resolves.toEqual({
      kind: 'no-work',
    })
    expect(await getClassifierRunRequestFacts(fixture.postId, adapter.slug)).toMatchObject([
      { run_identity_id: null, run_settled_at: null, no_work_at: expect.any(Date), stale_at: null },
    ])
    expect(await getClassifierRunFacts(fixture.postId, adapter.slug)).toEqual([])
  })

  it('rechecks a queued run when gating turns on and permits it once sponsored', async () => {
    await moderatorEvalsConfig.waitForInitialization()
    const fixture = await createCommunityModerationFixture()
    const run = await reserveCommunityModerationFixtureRun(fixture)
    onTestFinished(overrideDynamicConfigFieldsForTest(moderatorEvalsConfig, { enabled: true }))
    const target = { ...run, leaseSeconds: 60 }
    await expect(claimClassifierRun(adapter, target)).resolves.toEqual({ kind: 'stale' })
    expect(await getClassifierRunRequestFacts(fixture.postId, adapter.slug)).toMatchObject([
      { run_identity_id: null, run_settled_at: null, no_work_at: null, stale_at: null },
    ])
    await claimCommunityClassifierSlot(fixture.creator.id, fixture.community.id)
    await expect(reserveClassifierRun(adapter, fixture.subject)).resolves.toMatchObject({
      kind: 'reserved',
      run: { runId: run.runId },
    })
    await expect(claimClassifierRun(adapter, target)).resolves.toMatchObject({ kind: 'claimed' })
  })

  it('refuses provider spend if sponsorship ends after claim but before the call', async () => {
    const fixture = await createCommunityModerationFixture()
    const release = await sponsorCommunityModerationFixture(fixture)
    const run = await reserveCommunityModerationFixtureRun(fixture)
    const claim = await claimClassifierRun(adapter, { ...run, leaseSeconds: 60 })
    if (claim.kind !== 'claimed') throw new Error(`Unexpected claim: ${claim.kind}`)
    expect(await release()).toBe('ok')
    expect(
      await startClassifierProviderAttempt(adapter, { lease: claim.lease, maxAttempts: 2 }),
    ).toBe('stale')
    expect(await getClassifierRunFacts(fixture.postId, adapter.slug)).toMatchObject([
      { provider_attempts_started: 0, superseded_at: expect.any(Date), lease_token: null },
    ])
  })
})
