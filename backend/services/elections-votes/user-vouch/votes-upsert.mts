import { beginTransaction } from '@data-stores/psql'
import type {
  ElectionVoteMutationResult,
  ElectionVoteScore,
  VoteEventContext,
} from '../shared/index.mts'
import { upsertElectionVotesShared } from '../shared/vote-upsert.mts'
import { enqueueBulkUpdateUserVouchElectionVoteStats } from '@queues/vote-aggregation/enqueues/elections'
import { awaitReportedEnqueueAdmission } from '@queues/background/enqueues'
import { softDeleteUserFollowRelations, upsertUserMuteRelations } from '@services/entity-relations'
import { USER_VOUCH_ELECTION_CONFIG } from './config.mts'

const NULL_VOTE_CONTEXT: VoteEventContext = {
  ipAddress: null,
  deviceId: null,
  sessionId: null,
  userAgent: null,
}

export async function upsertUserVouchElectionVotes(
  userId: string,
  votes: Array<{ entityId: string; score: ElectionVoteScore }>,
  context: VoteEventContext = NULL_VOTE_CONTEXT,
): Promise<ElectionVoteMutationResult[]> {
  if (votes.length === 0) return []

  await using query = await beginTransaction()

  const insertedVotesInTransaction = await upsertElectionVotesShared(
    USER_VOUCH_ELECTION_CONFIG,
    userId,
    votes,
    context,
    { query },
  )
  const disengageTargetIds = insertedVotesInTransaction.flatMap(vote =>
    vote.score === -2 ? [vote.entity_id] : [],
  )
  if (disengageTargetIds.length > 0) {
    await softDeleteUserFollowRelations(userId, disengageTargetIds, { query })
    await upsertUserMuteRelations(userId, disengageTargetIds, { query })
  }
  await query.commit()

  await awaitReportedEnqueueAdmission(() =>
    enqueueBulkUpdateUserVouchElectionVoteStats([...new Set(votes.map(vote => vote.entityId))]),
  )
  return insertedVotesInTransaction
}
