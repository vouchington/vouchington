import { verify } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'
import { generateRsaSha256KeyPair } from '@modules/http-signatures'
import {
  fetchWithTimeoutResult,
  makeJsonResponse,
  VALID_REMOTE_ACTOR_PUBLIC_KEY_PEM,
} from '@voucha/test-helpers/remote-actor-fixtures'
import { fetchRemoteActorDocument } from './fetch-remote-actor-document.mts'

describe('fetchRemoteActorDocument signing', () => {
  it('signs the lookup as the given local account', async () => {
    const actorUri = 'https://remote.example/users/alice'
    const fetchWithTimeout = vi.fn<VitestLooseMock>()
    fetchWithTimeout.mockResolvedValueOnce(
      fetchWithTimeoutResult(
        makeJsonResponse({
          id: actorUri,
          inbox: `${actorUri}/inbox`,
          publicKey: {
            id: `${actorUri}#main-key`,
            publicKeyPem: VALID_REMOTE_ACTOR_PUBLIC_KEY_PEM,
          },
        }),
      ),
    )
    const { publicKeyPem, privateKeyPem } = generateRsaSha256KeyPair()
    const keyId = 'https://voucha.example/ap/users/1#main-key'

    await fetchRemoteActorDocument(actorUri, {
      fetchWithTimeout,
      validateUrl: async () => [{ address: '93.184.216.34', family: 4 }],
      getSigner: async () => ({ keyId, privateKeyPem }),
    })

    const { headers } = fetchWithTimeout.mock.calls[0]![0]
    const signature = /signature="([^"]+)"/.exec(headers.signature)![1]!
    const signed = `(request-target): get /users/alice\nhost: remote.example\ndate: ${headers.date}`
    expect(headers.signature).toContain(`keyId="${keyId}"`)
    expect(headers.signature).toContain('headers="(request-target) host date"')
    expect(
      verify('sha256', Buffer.from(signed), publicKeyPem, Buffer.from(signature, 'base64')),
    ).toBe(true)
  })
})
