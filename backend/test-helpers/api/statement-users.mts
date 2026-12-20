import { seedLists } from './statement-lists.mts'
import { getWebfingerAcct } from '../../modules/activitypub-uris/index.mts'
import { createMyLandingPage } from '../../services/my/index.mts'
import { updateUserFields } from '../../services/users/index.mts'
import {
  createTestUser,
  insertTestCommunity,
  insertTestCommunityMember,
} from '@voucha/test-helpers'

export async function userPaths(): Promise<Record<string, string>> {
  const user = await createTestUser()
  await updateUserFields(user.id, {
    is_fediverse_federation_enabled: true,
    community_memberships_visibility: 'everyone',
    follows_visibility: 'everyone',
    topic_follows_visibility: 'everyone',
    rss_feed_follows_visibility: 'everyone',
  })
  const page = await createMyLandingPage(user.id, { title: 'Public links', slug: 'public-links' })
  const community = await insertTestCommunity({ createdById: user.id, visibility: 'public' })
  await insertTestCommunityMember({ communityId: community.id, userId: user.id, role: 'owner' })
  await seedLists(user, community.id)

  const profile = `/api/v1/users/${user.username}`
  const paths: Record<string, string> = {
    '/api/v1/communities': `/api/v1/communities?q=${encodeURIComponent(community.name)}`,
    '/api/v1/users': `/api/v1/users?username=${user.username}`,
    '/.well-known/webfinger': `/.well-known/webfinger?resource=${encodeURIComponent(getWebfingerAcct(user.username!))}`,
    '/ap/users/:userId': `/ap/users/${user.id}`,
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
  return paths
}
