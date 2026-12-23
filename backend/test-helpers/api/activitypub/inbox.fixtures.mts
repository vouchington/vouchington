import { vi } from 'vitest'
import { generateRsaSha256KeyPair } from '@modules/http-signatures'
import {
  getOrFetchRemoteActorByKeyId,
  type RemoteActorRow,
} from '../../../services/remote-actors/index.mts'

export const randomSuffix = () => Math.random().toString(36).slice(2, 10)

function makeJsonResponse(body: unknown): Response {
  const bytes = new TextEncoder().encode(JSON.stringify(body))
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(bytes)
      controller.close()
    },
  })
  return new Response(stream, { status: 200 })
}

export async function createRemoteActorFixture(): Promise<{
  hostname: string
  actorUri: string
  keyId: string
  privateKeyPem: string
  remoteActor: RemoteActorRow
}> {
  const suffix = randomSuffix()
  const hostname = `remote-${suffix}.example`

  const actorUri = `https://${hostname}/users/actor-${suffix}`
  const keyId = `${actorUri}#main-key`
  const { publicKeyPem, privateKeyPem } = generateRsaSha256KeyPair()

  const fetchWithTimeout = vi.fn<VitestLooseMock>().mockResolvedValueOnce({
    response: makeJsonResponse({
      id: actorUri,
      inbox: `${actorUri}/inbox`,
      publicKey: { id: keyId, publicKeyPem },
    }),
    responseSignal: new AbortController().signal,
  })
  const validateUrl = vi
    .fn<VitestLooseMock>()
    .mockResolvedValue([{ address: '93.184.216.34', family: 4 }])
  const remoteActor = await getOrFetchRemoteActorByKeyId(keyId, { fetchWithTimeout, validateUrl })

  return { hostname, actorUri, keyId, privateKeyPem, remoteActor }
}
