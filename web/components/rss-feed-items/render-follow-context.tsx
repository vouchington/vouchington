import { FollowContextCard } from '@/components/social/follow-context-card'
import type { EntityFollowContextResponseBody } from '@/types/api-responses'
import type { useTranslations } from '@/lib/i18n/use-translations'
function hasFollowContext(totalValues: number[]): boolean {
  return totalValues.some(total => total > 0)
}

export function renderFollowContext(
  context: EntityFollowContextResponseBody | null,
  t: ReturnType<typeof useTranslations>,
) {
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
      title={t('extracted.rssFeedItems.rssFeedItemFollowContext.fromPeopleYouFollow_b18bce42')}
      sections={[
        {
          title: t(
            'extracted.rssFeedItems.rssFeedItemFollowContext.positiveSignalsForThisItem_73deb257',
          ),
          data: context.positive_by_following,
          emptyLabel: t(
            'extracted.rssFeedItems.rssFeedItemFollowContext.noFollowedUsersLeftAPositiveSignalForThis_7ad7df83',
          ),
        },
        {
          title: t(
            'extracted.rssFeedItems.rssFeedItemFollowContext.negativeSignalsForThisItem_400ea04a',
          ),
          data: context.negative_by_following,
          emptyLabel: t(
            'extracted.rssFeedItems.rssFeedItemFollowContext.noFollowedUsersLeftANegativeSignalForThis_7cda8738',
          ),
        },
      ]}
    />
  )
}
