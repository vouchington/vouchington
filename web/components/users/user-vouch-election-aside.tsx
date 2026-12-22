import type { UserVouchContextResponseBody } from '@/types/api-responses'
import { UserVouchElectionCard } from './user-vouch-election-card'

function isSentimentChoice(
  choice: import('@/lib/api/client/elections').ElectionVoteChoice | undefined,
): choice is import('@/lib/api/client/elections').SentimentChoice {
  return (
    choice === 'vouch' ||
    choice === 'like' ||
    choice === 'neutral' ||
    choice === 'dislike' ||
    choice === 'disavow'
  )
}

export function UserVouchElectionAside({
  context,
  userId,
  displayName,
  canCreateTrustSignal,
}: {
  context: UserVouchContextResponseBody | null
  userId: string
  displayName: string
  canCreateTrustSignal: boolean
}) {
  const choice = context?.election_vote?.choice
  return (
    <UserVouchElectionCard
      userId={userId}
      displayName={displayName}
      initialChoice={isSentimentChoice(choice) ? choice : null}
      canCreateTrustSignal={canCreateTrustSignal}
    />
  )
}
