import assert from 'node:assert/strict'
import { getActiveCommunityMembersById } from '@services/communities/members/batch'
import { getCommunityMember } from '@services/communities/members/get'
import { registerScenarioContract } from '../plan-expectations.mts'
import { runAndCapture } from '../run-support.mts'
import { seedUuid } from '../seed-data/common.mts'
import {
  COMMUNITY_MEMBERSHIP_CAP_COMMUNITY_ID,
  COMMUNITY_MEMBERSHIP_CAP_REGULAR_MEMBERS,
} from '../seed-data/community-membership-caps.mts'

/** The post-detail and moderation guards read one viewer's membership by community and user. */
export async function runCommunityMemberLookupScenario(): Promise<void> {
  const index = COMMUNITY_MEMBERSHIP_CAP_REGULAR_MEMBERS / 2
  registerScenarioContract('community-member-lookup', {
    expectations: [
      { kind: 'usesIndexes', indexes: ['idx_community_members__unique'], noSort: true },
      { kind: 'maxProcessedRows', relation: 'community_members', max: 2 },
    ],
  })
  await runAndCapture(
    'community-member-lookup',
    async () => {
      const member = await getCommunityMember(
        COMMUNITY_MEMBERSHIP_CAP_COMMUNITY_ID,
        seedUuid(index, '01'),
      )
      assert.equal(member?.id, seedUuid(index, '24'))
      assert.equal(member.role, 'member')
    },
    undefined,
    'getCommunityMember',
    { exactCapturedNames: ['getCommunityMember'] },
  )

  const scenario = 'community-ban-membership-by-id'
  registerScenarioContract(scenario, {
    forbidSequentialScans: ['community_members'],
    expectations: [
      { kind: 'usesIndexes', indexes: ['community_members_pkey'] },
      { kind: 'maxProcessedRows', relation: 'community_members', max: 1 },
    ],
  })
  await runAndCapture(
    scenario,
    async () => {
      const members = await getActiveCommunityMembersById([seedUuid(index, '24')], {})
      assert.equal(members.get(seedUuid(index, '01'))?.role, 'member')
    },
    undefined,
    'getActiveCommunityMembersById',
    { exactCapturedNames: ['getActiveCommunityMembersById'] },
  )
}
