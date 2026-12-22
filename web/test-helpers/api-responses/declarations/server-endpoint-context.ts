export interface WebFixtureServerEndpointContext {
  readonly adminLandingPages: Pick<
    typeof import('@/lib/api/server/admin-landing-pages'),
    'getAdminLandingPageCanonicalIdentity'
  >
  readonly copyrightNotices: Pick<
    typeof import('@/lib/api/server/copyright-notices'),
    | 'getCopyrightEmailIntakeReviewQueue'
    | 'getCopyrightJurisdictionAvailabilityServer'
    | 'getCopyrightNotices'
    | 'getCopyrightNoticeServer'
    | 'getCopyrightParticipantNoticeServer'
    | 'getCopyrightReviewQueue'
  >
  readonly adminOAuthClients: Pick<
    typeof import('@/lib/api/server/admin-oauth-clients'),
    'getAdminOAuthClients'
  >
  readonly apiKeys: Pick<typeof import('@/lib/api/server/api-keys'), 'getMyApiKeys'>
  readonly hackerNewsConfig: typeof import('@/lib/api/server/hacker-news-config')
  readonly captchaConfig: typeof import('@/lib/api/server/captcha-config')
  readonly contentLimits: typeof import('@/lib/api/server/content-limits')
  readonly communities: Pick<
    typeof import('@/lib/api/server/communities'),
    | 'getCommunities'
    | 'getCommunity'
    | 'getCommunityDetail'
    | 'getCommunityAiAgents'
    | 'getCommunityApplicationQuestions'
    | 'getCommunityApplications'
    | 'getCommunityInvites'
    | 'getCommunityListDomains'
    | 'getCommunityListItemCounts'
    | 'getCommunityListPosts'
    | 'getCommunityListRssFeeds'
    | 'getCommunityListTopics'
    | 'getCommunityListUrls'
    | 'getCommunityMembers'
    | 'getCommunityNews'
    | 'getCommunityPinnedPosts'
    | 'getCommunityPosts'
  >
  readonly communityAgentPrompts: Pick<
    typeof import('@/lib/api/server/community-agent-prompts'),
    'getCommunityAgentPromptHistory' | 'getCommunityAgentPrompts'
  >
  readonly communityAutomod: Pick<
    typeof import('@/lib/api/server/community-automod'),
    'getCommunityAutomodRecentActions' | 'getCommunityClassifierSlot'
  >
  readonly communityModeration: Pick<
    typeof import('@/lib/api/server/community-moderation'),
    | 'getCommunityBans'
    | 'getCommunityModerationQueue'
    | 'getCommunityModeratorStats'
    | 'getCommunityModlog'
  >
  readonly communityModeratorVacation: Pick<
    typeof import('@/lib/api/server/community-moderator-vacation'),
    'getMyModeratorVacation'
  >
  readonly communityRestrictions: Pick<
    typeof import('@/lib/api/server/community-restrictions'),
    'getCommunityRestrictions'
  >
  readonly entityRelations: Pick<
    typeof import('@/lib/api/server/entity-relations'),
    'getEntityRelations'
  >
  readonly featureFlags: Pick<typeof import('@/lib/api/server/feature-flags'), 'getFeatureFlags'>
  readonly feeds: Pick<
    typeof import('@/lib/api/server/feeds'),
    'getReferralLinksFeed' | 'getRssFeedItemsFeed'
  >
  readonly growthMetrics: Pick<typeof import('@/lib/api/server/growth-metrics'), 'getGrowthMetrics'>
  readonly householdInvitations: typeof import('@/lib/api/server/household-invitations')
  readonly households: Pick<
    typeof import('@/lib/api/server/households'),
    'getHouseholdMemberships' | 'getHouseholds'
  >
  readonly moderationAnalytics: Pick<
    typeof import('@/lib/api/server/moderation-analytics'),
    'getCommunityModerationAnalytics' | 'getCommunityModerationTransparency'
  >
  readonly modmail: Pick<
    typeof import('@/lib/api/server/modmail'),
    'getModmailInboxServer' | 'getModmailThreadMessagesServer'
  >
  readonly my: Pick<
    typeof import('@/lib/api/server/my'),
    | 'getMyCards'
    | 'getMyFriendRecommendations'
    | 'getMyReferralClicks'
    | 'getMyRewardsProgramPointValuations'
    | 'getMyRewardsProgramStatuses'
    | 'getMySpendingCategories'
    | 'getMyWebPushSubscriptions'
  >
  readonly oauthApps: Pick<typeof import('@/lib/api/server/oauth-apps'), 'getMyOAuthApps'>
  readonly oauthGrants: Pick<typeof import('@/lib/api/server/oauth-grants'), 'getMyOAuthGrants'>
  readonly referralLinks: Pick<
    typeof import('@/lib/api/server/referral-links'),
    'getAllMyReferralLinks'
  >
  readonly reports: Pick<
    typeof import('@/lib/api/server/reports'),
    'getCommunityPendingModerationReports'
  >
  readonly scopes: Pick<typeof import('@/lib/api/server/scopes'), 'getScopeCatalog'>
  readonly rssFeedCategories: Pick<
    typeof import('@/lib/api/server/rss-feed-categories'),
    'getAdminRssFeedCategories'
  >
  readonly rssFeedItems: Pick<typeof import('@/lib/api/server/rss-feed-items'), 'getRssFeedItem'>
  readonly topicRecommendations: Pick<
    typeof import('@/lib/api/server/topic-recommendations'),
    'getTopicRecommendation' | 'getTopHashtags'
  >
  readonly topicClaims: Pick<
    typeof import('@/lib/api/server/topic-claims'),
    'getMyTopicClaims' | 'getTopicClaims'
  >
  readonly topics: Pick<
    typeof import('@/lib/api/server/topics'),
    'getPublisherTypes' | 'getTopic' | 'getTopicFollowContext' | 'getTopics' | 'getUserTags'
  >
  readonly trendingCommunities: Pick<
    typeof import('@/lib/api/server/trending-communities'),
    'getTrendingCommunities'
  >
  readonly users: Pick<
    typeof import('@/lib/api/server/users'),
    | 'getUserCommunitiesCollection'
    | 'getUserDataRequestServer'
    | 'getUserHostnamesCollection'
    | 'getUserPostsCollection'
    | 'getUserRssFeedsCollection'
    | 'getUserTopicsCollection'
    | 'getUserUrlsCollection'
    | 'getUserUsersCollection'
  >
}
