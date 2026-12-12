import { onTestFinished } from 'vitest'
import {
  claimCommunityClassifierSlot,
  releaseCommunityClassifierSlot,
} from '../../../../services/classifiers/community-slots.mts'
import { moderatorEvalsConfig } from '../../../../services/classifiers/moderator-evals-config.mts'
import { overrideDynamicConfigFieldsForTest } from '../../../dynamic-config.mts'
import type { CommunityModerationFixture } from './community-moderation-fixture.mts'

export async function sponsorCommunityModerationFixture({
  creator,
  community,
}: CommunityModerationFixture) {
  await moderatorEvalsConfig.waitForInitialization()
  onTestFinished(overrideDynamicConfigFieldsForTest(moderatorEvalsConfig, { enabled: true }))
  const result = await claimCommunityClassifierSlot(creator.id, community.id)
  if (result !== 'ok') throw new Error(`Could not sponsor community: ${result}`)
  return () => releaseCommunityClassifierSlot(creator.id, community.id)
}
