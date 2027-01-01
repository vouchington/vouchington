import { insertTestImage } from '../entities/images-insert.mts'
import { insertTestMediaUpload } from '../entities/media-uploads.mts'
import { insertTestEvalKeyMetadata } from '../data-stores/psql/eval-keys.mts'
import type { CreatePostInput } from '../../services/posts/types.mts'
import { createPost } from '../../services/posts/index.mts'
import { createTestUserProfileLink } from '@voucha/test-helpers/entities/dispatch'
import { insertTestCard } from '@voucha/test-helpers/entities/cards'
import {
  insertTestCommunity,
  insertTestCommunityBan,
  createTestUrlWithHostname,
  createRandomTestProviderUserId,
  insertTestOAuthAccount,
  connectTestOAuthAccount,
  insertTestFriend,
  insertEntityRelation,
  WEB_PROVENANCE,
} from '@voucha/test-helpers'
import { encodeDescendingCursorBefore } from '../modules/pagination/uuid-cursors.mts'
import type { PrivateUser } from '../../services/users/types.mts'
import { grantConsent } from '../../services/user-consents/create.mts'
import { dismissAside } from '../../services/aside-preferences/dismiss.mts'
import { upsertWebPushSubscription } from '../../services/notifications/push-subscriptions.mts'
import { createOwnedOAuthApp } from '../../services/oauth-authorization-server/index.mts'
import {
  issueTestOAuthTokens,
  randomTestOAuthRedirectUri,
} from '../services/oauth-authorization-server/test-support.mts'
import { insertTestPasskey } from '../entities/passkeys.mts'
import { insertTestTotpAuthenticator } from '../entities/totp.mts'
import { createTestApiKey } from '../api-keys.mts'

export async function seedAccountCollections(user: PrivateUser) {
  await insertTestEvalKeyMetadata(user.id)
  await insertTestPasskey(user.id, user.id)
  await insertTestTotpAuthenticator(user.id, user.id)
  await createTestApiKey(user.id, 'rss', 'Reading', ['rss:read'])
  await grantConsent(user.id, 'privacy_policy', '1.0')
  await dismissAside(user.id, 'welcome')
  const { oauth_app } = await createOwnedOAuthApp(user.id, {
    client_name: `Reader ${user.id}`,
    redirect_uris: [randomTestOAuthRedirectUri()],
    scopes: ['mcp.user:read'],
  })
  await issueTestOAuthTokens(user)
  const endpoint = `https://push.example.com/${user.id}`
  await upsertWebPushSubscription({
    userId: user.id,
    endpoint,
    p256dh: `${endpoint}-p256dh`,
    auth: `${endpoint}-auth`,
    expirationTimeMs: null,
    userAgent: 'vitest',
  })
  return encodeDescendingCursorBefore(oauth_app.id, 'admin-oauth-clients:all')
}

export async function seedProfileLists(userId: string, peer: PrivateUser) {
  await insertEntityRelation(
    'relation__user__vouch__url',
    userId,
    await createTestUrlWithHostname(),
  )
  await createTestUserProfileLink(userId, await createTestUrlWithHostname())
  const other = await insertTestCommunity({ createdById: peer.id, visibility: 'public' })
  await insertTestCommunityBan({ communityId: other.id, userId, bannedById: peer.id })

  const account = createRandomTestProviderUserId()
  const friend = createRandomTestProviderUserId()
  await insertTestOAuthAccount('github', account, null)
  await connectTestOAuthAccount('github', userId, account)
  await insertTestOAuthAccount('github', friend, null)
  await connectTestOAuthAccount('github', peer.id, friend)
  await insertTestFriend('github', account, friend)

  const card = await insertTestCard({ createdById: peer.id })
  const experience: CreatePostInput = {
    post_type: 'experience',
    experience_template_key: null,
    title: 'My application',
    markdown: 'I submitted my application.',
    structured_data: {
      topic_ids: [card],
      outcome_text: 'Application submitted',
      application_date: '2025-01-01',
    },
  }
  const anchor = await createPost(peer, WEB_PROVENANCE, experience)
  await createPost(peer, WEB_PROVENANCE, {
    ...experience,
    title: 'Application update',
    follow_up_to_post_id: anchor.id,
  })
  await insertEntityRelation('relation__user__follow__experience_series', userId, anchor.id)
}

export async function uploadPaths(userId: string) {
  const [image, media] = await Promise.all([insertTestImage(userId), insertTestMediaUpload(userId)])
  return {
    '/api/v1/images/:id/upload-state': `/api/v1/images/${image}/upload-state`,
    '/api/v1/media/:id': `/api/v1/media/${media}`,
  }
}
