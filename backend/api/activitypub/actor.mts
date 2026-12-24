import { getUserPublicByAnyCached } from '@services/entity-fetch'
import app from '../app.mts'
import type { Context } from '@jongleberry/api-server'
import { setAnonymousPublicCacheHeaders, validateUUIDParam } from '../response-helpers.mts'
import { getUserDisplayName, isFederationEnabledForUser } from '@services/users'
import { getSiteUrl } from '@modules/utils'
import { getOrCreateActorKeyPair } from '@services/ap-actor-keys'
import {
  AP_CONTEXT,
  getActorFollowersUri,
  getActorFollowingUri,
  getActorKeyId,
  getActorOutboxUri,
  getActorUri,
  getSharedInboxUri,
} from '@modules/activitypub-uris'

// Actor documents are fetched anonymously by remote fediverse servers — no Vouchington session
// applies, so this route intentionally skips response-helpers.mts's session-auth preamble.
// The id is UUID-only because a username can change. `preferredUsername` carries the username:
// servers join it to our hostname to show the @name@domain address, and Mastodon rejects an actor
// without it.
app.route('/ap/users/:userId').get(async (ctx: Context) => {
  await ctx.applyRouteRateLimit('GET:/ap/users/:userId', { identityMode: 'ip-only' })
  const userId = validateUUIDParam(ctx, 'userId')

  const user = await getUserPublicByAnyCached(userId)
  ctx.assert(user?.username, 404, 'Not Found')
  ctx.assert(await isFederationEnabledForUser(userId), 404, 'Not Found')

  const keyPair = await getOrCreateActorKeyPair(userId)
  const actorUri = getActorUri(userId)

  setAnonymousPublicCacheHeaders(ctx, null)
  ctx.response.buffer(
    Buffer.from(
      JSON.stringify({
        '@context': AP_CONTEXT,
        id: actorUri,
        type: 'Person',
        preferredUsername: user.username,
        name: getUserDisplayName(user),
        url: getSiteUrl(`/user/${user.username}`),
        manuallyApprovesFollowers: false,
        // Shared inbox is the only inbox this app implements (Phase C2) — outbox/followers/
        // following are advertised per the Person vocabulary's required shape, but the
        // corresponding collection endpoints are not yet built (Phase C4+).
        inbox: getSharedInboxUri(),
        outbox: getActorOutboxUri(userId),
        followers: getActorFollowersUri(userId),
        following: getActorFollowingUri(userId),
        endpoints: { sharedInbox: getSharedInboxUri() },
        publicKey: {
          id: getActorKeyId(userId),
          owner: actorUri,
          publicKeyPem: keyPair.public_key_pem,
        },
      }),
    ),
    'application/activity+json',
  )
})
