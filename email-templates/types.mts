import type { LocalizedEmailProps } from '@vouchington/email'

import type { Money } from '@ts-shared/money'

export type ApiKeyExpiryEmailProps = LocalizedEmailProps & {
  label: string
  expiresAt: string
  apiKeysUrl: string
}

export type ApiKeyIssuedEmailProps = LocalizedEmailProps & {
  event: 'created' | 'rotated'
}

export type CommunityInviteEmailProps = LocalizedEmailProps & {
  communityName: string
  inviterName: string
  code: string
}

export type LoginTokenEmailProps = LocalizedEmailProps & {
  emailAddress: string
  token: string
  expiration: string
}

export type ReauthenticationEmailProps = LocalizedEmailProps & {
  token: string
  expiresInMinutes: number
}

export type EmailVerificationEmailProps = LocalizedEmailProps & {
  token: string
}

export type DataExportReadyEmailProps = LocalizedEmailProps & {
  downloadUrl: string
  expiresInDays: number
}

export type RenewalPriceIncreaseEmailProps = LocalizedEmailProps & {
  plan: string
  interval: string
  currentPrice: Money
  newPrice: Money
  renewsAt: string | Date
  membershipUrl: string
}

export type WelcomeEmailProps = LocalizedEmailProps & {
  userName?: string
}

export type CommunityApplicationDecisionEmailProps = LocalizedEmailProps & {
  communityName: string
  communityUrl: string
  status: 'approved' | 'rejected'
  rejectionReason?: string
}

export type CommunityRoleChangeEmailProps = LocalizedEmailProps & {
  communityName: string
  communityUrl: string
  newRole: 'owner' | 'moderator' | 'member'
  direction: 'promoted' | 'demoted'
}

export type CommunityOwnershipTransferEmailProps = LocalizedEmailProps & {
  communityName: string
  communityUrl: string
  recipientRole: 'new_owner' | 'previous_owner'
}

export type FollowTopicsEmailProps = LocalizedEmailProps & {
  userName?: string
  topics: {
    name: string
    url: string
    reason?: string
  }[]
  settingsUrl: string
  unsubscribeUrl: string
  physicalAddress: string
}

export type PostReferralLinkEmailProps = LocalizedEmailProps & {
  userName?: string
  referralPrograms: {
    name: string
    url: string
    linkCount?: number
  }[]
  settingsUrl: string
  unsubscribeUrl: string
  physicalAddress: string
}

export type FollowNewsSourcesEmailProps = LocalizedEmailProps & {
  userName?: string
  sources: {
    name: string
    url: string
    description?: string
  }[]
  settingsUrl: string
  unsubscribeUrl: string
  physicalAddress: string
}

export type CommunityModerationSummaryEmailProps = LocalizedEmailProps & {
  userName?: string
  generatedForDate: string
  settingsUrl: string
  unsubscribeUrl: string
  physicalAddress: string
  remainingCommunityCount: number
  /** Counts at or above this display as capped ("99+"); the collection saturates them here. */
  countCap: number
  communities: {
    communityId: string
    name: string
    url: string
    pendingPostReviews: number
    pendingApplications: number
    pendingReports: number
    escalatedItems: number
    suspectedBanEvaders: number
    newMembers: number
    departedMembers: number
    netMemberChange: number | null
    totalActiveMembers: number
    newDiscussionPosts: number
    newReviewPosts: number
    newExperiencePosts: number
    topDiscussionTitle: string | null
    topDiscussionReplyCount: number
    activeMemberCount: number
    activeMemberRate: number | null
  }[]
}
