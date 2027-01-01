import { getOrCreateActorKeyPair } from '../../services/ap-actor-keys/index.mts'
import { createTestUser } from './statement-actor.mts'
import { seedProfileLists } from './statement-account.mts'
import { seedCommunityModeration } from './statement-community.mts'
import { insertTestUserModNote } from '@voucha/test-helpers/entities/user-mod-notes'
import { seedLists } from './statement-lists.mts'
import { getWebfingerAcct } from '../../modules/activitypub-uris/index.mts'
import { createMyLandingPage } from '../../services/my/index.mts'
import { updateUserFields } from '../../services/users/index.mts'
import {
  insertEntityRelation,
  createTestUrlWithHostname,
  createTestConversation,
  createTestDirectMessage,
  createTestConversationMessage,
  insertTestCommunityInvite,
  insertTestPendingCommunityPostReview,
  createTestDirectConversation,
  createTestModmailThread,
  insertTestCommunityBan,
  insertTestCommunityApplication,
  insertTestPost,
  insertTestCommunity,
  insertTestCommunityMember,
} from '@voucha/test-helpers'

export async function userPaths(owner?: Awaited<ReturnType<typeof createTestUser>>) {
  const user = owner ?? (await createTestUser())
  await updateUserFields(user.id, {
    is_fediverse_federation_enabled: true,
    community_memberships_visibility: 'everyone',
    follows_visibility: 'everyone',
    likes_visibility: 'everyone',
    topic_follows_visibility: 'everyone',
    rss_feed_follows_visibility: 'everyone',
  })
  // The first actor GET persists a key pair. Measure the steady-state read.
  await getOrCreateActorKeyPair(user.id)
  const page = await createMyLandingPage(user.id, { title: 'Public links', slug: 'public-links' })
  const community = await insertTestCommunity({ createdById: user.id, visibility: 'public' })
  await insertTestCommunityMember({ communityId: community.id, userId: user.id, role: 'owner' })
  await insertEntityRelation(
    'relation__user__vouch__url',
    user.id,
    await createTestUrlWithHostname(),
  )
  const followedId = await seedLists(user, community.id)
  const profiles = { ownerId: user.id, followedId }

  const profile = `/api/v1/users/${user.username}`
  const paths: Record<string, string> = {
    '/api/v1/communities': `/api/v1/communities?q=${encodeURIComponent(community.name)}`,
    '/api/v1/users': `/api/v1/users?username=${user.username}`,
    '/.well-known/webfinger': `/.well-known/webfinger?resource=${encodeURIComponent(getWebfingerAcct(user.username!))}`,
    '/ap/users/:userId': `/ap/users/${user.id}`,
    '/api/v1/users/:idOrSlug/shares': `${profile}/shares`,
    '/api/v1/users/:idOrSlug/vouched-links': `${profile}/vouched-links`,
    '/api/v1/users/:idOrSlug': profile,
    '/api/v1/users/:username/landing-page': `${profile}/landing-page`,
    '/api/v1/users/:username/landing-pages/:slug': `${profile}/landing-pages/${page.slug}`,
  }
  for (const [collection, list] of Object.entries({
    communities: 'member',
    domains: 'blocked',
    posts: 'saved',
    'rss-feed-items': 'saved',
    'rss-feeds': 'following',
    topics: 'following',
    urls: 'saved',
    users: 'following',
  })) {
    paths[`/api/v1/users/:idOrSlug/${collection}/:listType`] = `${profile}/${collection}/${list}`
  }
  for (const suffix of [
    '',
    '/application-questions',
    '/list-items/counts',
    '/list-items/domains',
    '/list-items/posts',
    '/list-items/rss-feeds',
    '/list-items/topics',
    '/list-items/urls',
    '/members',
    '/news',
    '/pinned-posts',
    '/posts',
  ]) {
    paths[`/api/v1/communities/:idOrSlug${suffix}`] =
      `/api/v1/communities/${community.slug}${suffix}`
  }
  if (!owner) return { paths, profiles }

  const peer = await createTestUser()
  await seedProfileLists(user.id, peer)
  const direct = await createTestDirectConversation({ user1Id: user.id, user2Id: peer.id })
  const chat = await createTestConversation({ createdById: user.id })
  const communityId = community.id
  await insertTestUserModNote({
    communityId,
    targetUserId: peer.id,
    authorUserId: user.id,
    body: 'Reviewed',
  })
  const modmail = await createTestModmailThread({
    communityId,
    subjectUserId: peer.id,
    modUserId: user.id,
  })
  await createTestConversationMessage({
    conversationId: chat.id,
    createdById: user.id,
    content: { text: 'Hello' },
  })
  for (const conversationId of [direct.id, modmail.id])
    await createTestDirectMessage({ conversationId, createdById: peer.id, bodyText: 'Hello' })
  await insertTestCommunityInvite({
    communityId,
    invitedById: user.id,
    invitedUserId: (await createTestUser()).id,
  })
  const application = await insertTestCommunityApplication({ communityId, userId: peer.id })
  const banned = await createTestUser()
  const ban = await insertTestCommunityBan({ communityId, userId: banned.id, bannedById: user.id })
  const postId = await insertTestPost({
    communityId,
    createdById: user.id,
    slug: `budget-${communityId}`,
    title: 'Community post',
    markdown: 'A community post',
  })
  await insertTestPendingCommunityPostReview({ communityId, postId, submittedById: user.id })
  const promptId = await seedCommunityModeration(user, peer, communityId)
  for (const suffix of [
    '/agent-prompts',
    '/agent-prompts/history',
    '/ai-agents',
    '/applications',
    '/automod/recent-actions',
    '/bans',
    '/classifier-slot',
    '/invites',
    '/moderation-analytics',
    '/moderation-queue',
    '/moderation-transparency',
    '/moderator-stats',
    '/moderator-vacation',
    '/modlog',
    '/modmail',
    '/personal-evals',
    '/posts/pending',
    '/reports/pending',
    '/restrictions',
    '/saved-replies',
  ]) {
    paths[`/api/v1/communities/:idOrSlug${suffix}`] =
      `/api/v1/communities/${community.slug}${suffix}`
  }
  const base = `/api/v1/communities/${community.slug}`
  return {
    profiles,
    paths: {
      '/api/v1/admin/warnings': `/api/v1/admin/warnings?userId=${user.id}`,
      // A peer without a subscription avoids a live Stripe invoice lookup.
      '/api/v1/memberships/refundable-charges': `/api/v1/memberships/refundable-charges?user_id=${peer.id}`,
      '/api/v1/users/:userId/mod-notes': `/api/v1/users/${peer.id}/mod-notes`,
      '/api/v1/users/:userId/moderation-context': `/api/v1/users/${peer.id}/moderation-context`,
      ...paths,
      '/api/v1/communities/:idOrSlug/agent-prompts/:promptId': `${base}/agent-prompts/${promptId}`,
      '/api/v1/communities/:idOrSlug/applications/:id': `${base}/applications/${application.id}`,
      '/api/v1/communities/:idOrSlug/bans/:banId': `${base}/bans/${ban.id}`,
      '/api/v1/communities/:idOrSlug/bans/users/:userId': `${base}/bans/users/${banned.id}`,
      '/api/v1/communities/:idOrSlug/modmail/:conversationId': `${base}/modmail/${modmail.id}`,
      '/api/v1/communities/:idOrSlug/modmail/:conversationId/messages': `${base}/modmail/${modmail.id}/messages`,
      '/api/v1/communities/:idOrSlug/posts/:postId/moderation-results': `${base}/posts/${postId}/moderation-results`,
      '/api/v1/my/conversations/:conversationId/messages': `/api/v1/my/conversations/${chat.id}/messages`,
      '/api/v1/my/messages/:conversationId': `/api/v1/my/messages/${direct.id}`,
      '/api/v1/my/messages/:conversationId/messages': `/api/v1/my/messages/${direct.id}/messages`,
      '/api/v1/my/messages/:conversationId/participants': `/api/v1/my/messages/${direct.id}/participants`,
      '/api/v1/my/landing-pages/:pageId': `/api/v1/my/landing-pages/${page.id}`,
      '/api/v1/my/landing-pages/:pageId/analytics': `/api/v1/my/landing-pages/${page.id}/analytics`,
      '/api/v1/admin/landing-pages/:pageId': `/api/v1/admin/landing-pages/${page.id}`,
      '/api/v1/admin/users/:userId/landing-pages': `/api/v1/admin/users/${user.id}/landing-pages`,
      '/api/v1/admin/users/:username/landing-pages/:slug/analytics': `/api/v1/admin/users/${user.username}/landing-pages/${page.slug}/analytics`,
      '/api/v1/memberships/history/:userId': `/api/v1/memberships/history/${user.id}`,
    },
  }
}
