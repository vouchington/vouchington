import { describe, expect, it } from 'vitest'
import { getActorKeyId, getActorUri } from '@modules/activitypub-uris'
import { getActorPrivateKeyPem, getOrCreateActorKeyPair } from '@services/ap-actor-keys'
import { createFederatedUser } from '@voucha/test-helpers/ap-inbox-activity-fixtures'
import { createTestUserDirect } from '@voucha/test-helpers'
import { getLookupSigner } from './lookup-signer.mts'

const actor = 'https://remote.example/users/alice'
const follow = (userId: string) => ({
  id: `${actor}/follows/1`,
  type: 'Follow',
  actor,
  object: getActorUri(userId),
})

describe('getLookupSigner', () => {
  it('signs as the account being followed or unfollowed', async () => {
    const user = await createFederatedUser()
    await getOrCreateActorKeyPair(user.id)
    const signer = {
      keyId: getActorKeyId(user.id),
      privateKeyPem: await getActorPrivateKeyPem(user.id),
    }

    expect(await getLookupSigner(follow(user.id))).toEqual(signer)
    expect(
      await getLookupSigner({
        id: `${actor}/undo/1`,
        type: 'Undo',
        actor,
        object: follow(user.id),
      }),
    ).toEqual(signer)
  })

  it('does not sign as an account that has not opted in', async () => {
    const user = await createTestUserDirect()
    await getOrCreateActorKeyPair(user.id)

    expect(await getLookupSigner(follow(user.id))).toBeUndefined()
  })
})
