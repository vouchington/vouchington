import { beginTransaction, write } from '@data-stores/psql'
import { claimCommunityAdmission } from '../services/communities/bans/claim-admission.mts'
import sql from 'sql-template-strings'
import { runCleanupBehindTestWrite } from './postgres-client-lock-observer.mts'
import { insertTestCommunityMember } from './entities/community-members.mts'

export function runBehindTestCommunityAdmission<Result>(
  communityId: string,
  userId: string,
  contender: () => Promise<Result>,
): Promise<Result> {
  return runCleanupBehindTestWrite(
    'claimCommunityAdmission',
    async query => {
      await claimCommunityAdmission(communityId, userId, { query })
      await insertTestCommunityMember({ communityId, userId, query })
    },
    contender,
  )
}

export async function runOverlappingTestCommunityAdmissionClaims(
  communityId: string,
  userId: string,
) {
  await runCleanupBehindTestWrite(
    'claimCommunityAdmission',
    query => claimCommunityAdmission(communityId, userId, { query }),
    async () => {
      await using query = await beginTransaction()
      await claimCommunityAdmission(communityId, userId, { query })
      await query.commit()
    },
  )

  const { rows } = await write(sql`/* checkCommunityAdmissionClaim */
    SELECT user_id FROM community_admission_claims
    WHERE community_id = ${communityId} AND user_id = ${userId}`)
  return rows
}
