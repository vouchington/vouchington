import { FollowContextCard } from '@/components/social/follow-context-card'
import type { UserVouchContextResponseBody } from '@/types/api-responses'
import type { Translator } from '@ts-shared/ui-messages'

function hasFollowContext(totalValues: number[]): boolean {
  return totalValues.some(total => total > 0)
}

export default function UserVouchFollowContext({
  context,
  t,
}: {
  context: UserVouchContextResponseBody | null
  t: Translator
}) {
  if (!context) return null
  if (
    !hasFollowContext([
      context.positive_by_following?.total ?? 0,
      context.negative_by_following?.total ?? 0,
    ])
  ) {
    return null
  }

  return (
    <FollowContextCard
      title={t('extracted.users.userVouchFollowContext.fromPeopleYouFollow_b18bce42')}
      sections={[
        {
          title: t('extracted.users.userVouchFollowContext.positiveSignalsForThisUser_fc1a9005'),
          data: context.positive_by_following,
          emptyLabel: t(
            'extracted.users.userVouchFollowContext.noFollowedUsersLeftAPositiveSignal_93abd46c',
          ),
        },
        {
          title: t('extracted.users.userVouchFollowContext.negativeSignalsForThisUser_19e5e2df'),
          data: context.negative_by_following,
          emptyLabel: t(
            'extracted.users.userVouchFollowContext.noFollowedUsersLeftANegativeSignal_7121da44',
          ),
        },
      ]}
    />
  )
}
