import { type EmailTranslator, Button, Section, Text } from '@vouchington/email'

import { borderRadius, colors, styles } from './styles.mts'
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

const card = {
  backgroundColor: colors.muted,
  border: `1px solid ${colors.border}`,
  borderRadius,
  padding: '16px',
  margin: '12px 0',
}

const cardHeading = {
  fontSize: '14px',
  fontWeight: 'bold',
  margin: '0 0 6px 0',
  color: colors.foreground,
}

const statLine = {
  fontSize: '13px',
  lineHeight: '20px',
  margin: '0',
  color: colors.foreground,
}

const statLabel = {
  color: colors.mutedFg,
}

const digestHeading = {
  fontSize: '11px',
  fontWeight: 'bold',
  margin: '10px 0 4px 0',
  color: colors.mutedFg,
  textTransform: 'uppercase' as const,
}

export function CommunityModerationSummaryCard({
  community,
  countCap,
  t,
}: {
  community: Community
  countCap: number
  t: EmailTranslator
}) {
  return (
    <Section style={card}>
      <Text style={cardHeading}>{community.name}</Text>
      <Text style={statLine}>
        <strong style={statLabel}>{`${t('pendingPostReviews')}:`}</strong>{' '}
        {displayCount(community.pendingPostReviews, countCap, t)}
      </Text>
      <Text style={statLine}>
        <strong style={statLabel}>{`${t('pendingApplications')}:`}</strong>{' '}
        {displayCount(community.pendingApplications, countCap, t)}
      </Text>
      <Text style={statLine}>
        <strong style={statLabel}>{`${t('pendingReports')}:`}</strong>{' '}
        {displayCount(community.pendingReports, countCap, t)}
      </Text>
      <Text style={statLine}>
        <strong style={statLabel}>{`${t('escalatedItems')}:`}</strong>{' '}
        {displayCount(community.escalatedItems, countCap, t)}
      </Text>
      <Text style={statLine}>
        <strong style={statLabel}>{`${t('suspectedBanEvaders')}:`}</strong>{' '}
        {displayCount(community.suspectedBanEvaders, countCap, t)}
      </Text>
      <Text style={digestHeading}>{t('activityHeading')}</Text>
      <Text style={statLine}>
        <strong style={statLabel}>{`${t('memberChange')}:`}</strong>{' '}
        {displayMemberChange(community, countCap, t)}
      </Text>
      <Text style={statLine}>
        <strong style={statLabel}>{`${t('totalActiveMembers')}:`}</strong>{' '}
        {displayCount(community.totalActiveMembers, countCap, t)}
      </Text>
      <Text style={statLine}>
        <strong style={statLabel}>{`${t('newDiscussions')}:`}</strong>{' '}
        {displayCount(community.newDiscussionPosts, countCap, t)}
      </Text>
      <Text style={statLine}>
        <strong style={statLabel}>{`${t('newReviews')}:`}</strong>{' '}
        {displayCount(community.newReviewPosts, countCap, t)}
      </Text>
      <Text style={statLine}>
        <strong style={statLabel}>{`${t('newExperiences')}:`}</strong>{' '}
        {displayCount(community.newExperiencePosts, countCap, t)}
      </Text>
      {community.topDiscussionTitle !== null ? (
        <Text style={statLine}>
          <strong style={statLabel}>{`${t('topDiscussion')}:`}</strong>{' '}
          {`${community.topDiscussionTitle} (${displayTopDiscussionReplies(community.topDiscussionReplyCount, countCap, t)})`}
        </Text>
      ) : null}
      <Text style={statLine}>
        <strong style={statLabel}>{`${t('activeMembers')}:`}</strong>{' '}
        {community.activeMemberRate === null
          ? displayCount(community.activeMemberCount, countCap, t)
          : `${displayCount(community.activeMemberCount, countCap, t)} (${Math.round(community.activeMemberRate * 100)}%)`}
      </Text>
      <Section style={styles.buttonContainer}>
        <Button
          href={community.url}
          style={styles.secondaryButton}
        >
          {t('itemButton')}
        </Button>
      </Section>
    </Section>
  )
}
