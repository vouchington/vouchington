import type { UiLocale } from '@ts-shared/languages/ui-locales'
import { emailOptional, type EmailTranslator } from '@vouchington/email'

import { getLocalizedSignoff } from './locale.mts'
import type { CommunityModerationSummaryEmailProps } from './types.mts'

type Community = CommunityModerationSummaryEmailProps['communities'][number]

function displayCount(count: number, cap: number, t: EmailTranslator): string {
  const limit = cap - 1
  return count >= cap ? t('countCapped', { limit }) : String(count)
}

function displayMemberChange(community: Community, cap: number, t: EmailTranslator): string {
  if (community.netMemberChange === null) {
    return `${t('newMembers')}: ${displayCount(community.newMembers, cap, t)}, ${t('departedMembers')}: ${displayCount(community.departedMembers, cap, t)}`
  }
  if (community.netMemberChange >= cap) return `+${t('countCapped', { limit: cap - 1 })}`
  if (community.netMemberChange <= -cap) return `-${t('countCapped', { limit: cap - 1 })}`
  return community.netMemberChange > 0
    ? `+${community.netMemberChange}`
    : String(community.netMemberChange)
}

function displayTopDiscussionReplies(count: number, cap: number, t: EmailTranslator): string {
  return count >= cap
    ? t('topDiscussionRepliesCapped', { limit: cap - 1 })
    : t('topDiscussionReplies', { count })
}

export function remainingCommunitiesCopy(count: number, t: EmailTranslator): string {
  return count >= 100
    ? t('moreCommunitiesCapped', { count: t('countCapped', { limit: 99 }) })
    : t('moreCommunities', { count })
}

export function renderCommunityModerationSummaryText(
  props: CommunityModerationSummaryEmailProps,
  t: EmailTranslator,
  locale: UiLocale,
): string {
  const dateVars = { date: props.generatedForDate }
  const { countCap } = props
  const communitySummaries = props.communities.flatMap(community => [
    community.name,
    `${t('pendingPostReviews')}: ${displayCount(community.pendingPostReviews, countCap, t)}`,
    `${t('pendingApplications')}: ${displayCount(community.pendingApplications, countCap, t)}`,
    `${t('pendingReports')}: ${displayCount(community.pendingReports, countCap, t)}`,
    `${t('escalatedItems')}: ${displayCount(community.escalatedItems, countCap, t)}`,
    `${t('suspectedBanEvaders')}: ${displayCount(community.suspectedBanEvaders, countCap, t)}`,
    t('activityHeading'),
    `${t('memberChange')}: ${displayMemberChange(community, countCap, t)}`,
    `${t('totalActiveMembers')}: ${displayCount(community.totalActiveMembers, countCap, t)}`,
    `${t('newDiscussions')}: ${displayCount(community.newDiscussionPosts, countCap, t)}`,
    `${t('newReviews')}: ${displayCount(community.newReviewPosts, countCap, t)}`,
    `${t('newExperiences')}: ${displayCount(community.newExperiencePosts, countCap, t)}`,
    ...(community.topDiscussionTitle !== null
      ? [
          `${t('topDiscussion')}: ${community.topDiscussionTitle} (${displayTopDiscussionReplies(community.topDiscussionReplyCount, countCap, t)})`,
        ]
      : []),
    `${t('activeMembers')}: ${community.activeMemberRate === null ? displayCount(community.activeMemberCount, countCap, t) : `${displayCount(community.activeMemberCount, countCap, t)} (${Math.round(community.activeMemberRate * 100)}%)`}`,
    `${t('itemButton')}: ${community.url}`,
    '',
  ])

  return [
    emailOptional(t, 'greeting', props.userName),
    '',
    t('bodyText', dateVars),
    '',
    ...communitySummaries,
    ...(props.remainingCommunityCount > 0
      ? [remainingCommunitiesCopy(props.remainingCommunityCount, t), '']
      : []),
    `${t('settings')}: ${props.settingsUrl}`,
    '',
    getLocalizedSignoff(locale),
    '',
    `${t('unsubscribe')}: ${props.unsubscribeUrl}`,
    '',
    props.physicalAddress,
  ].join('\n')
}
