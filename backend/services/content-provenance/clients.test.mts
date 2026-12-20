import { randomUUID } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'
import { caches } from '@services/entity-cache/caches'
import {
  createOwnedOAuthApp,
  unverifyOAuthClient,
  updateOwnedOAuthApp,
  verifyOAuthClient,
} from '@services/oauth-authorization-server'
import { resolveClientIdMetadataDocument } from '@services/oauth-authorization-server/client-id-metadata-document'
import { createTestUserDirect } from '@voucha/test-helpers/entities/users'
import { randomTestOAuthRedirectUri } from '@voucha/test-helpers/services/oauth-authorization-server/test-support'
import { getProvenanceClients } from './clients.mts'

// Invalidation markers can suppress asynchronous fills immediately after a write. Prime the
// next write's preimage explicitly so each assertion exercises a populated entry.
async function primeClient(id: string) {
  const client = (await getProvenanceClients([id])).get(id)
  expect(client).toBeDefined()
  await caches.provenance_clients.set(id, client!)
  return client!
}

describe('OAuth provenance client cache', () => {
  it('keeps the committed rename and repairs a failed eviction', async () => {
    const owner = await createTestUserDirect()
    const { oauth_app: app } = await createOwnedOAuthApp(owner.id, {
      client_name: 'Reader',
      redirect_uris: [randomTestOAuthRedirectUri()],
      scopes: ['mcp.user:read'],
    })
    expect((await primeClient(app.id)).client_name).toBe('Reader')
    const repaired = Promise.withResolvers<void>()
    const remove = caches.provenance_clients.delete
    using eviction = vi.spyOn(caches.provenance_clients, 'delete')
    eviction
      .mockRejectedValueOnce(new Error('Transient eviction failure'))
      .mockRejectedValueOnce(new Error('Still unavailable'))
      .mockImplementationOnce(async (...args) => {
        const result = await remove.call(caches.provenance_clients, ...args)
        repaired.resolve()
        return result
      })
    await updateOwnedOAuthApp(owner.id, app.id, { client_name: 'Renamed' })
    await repaired.promise
    expect((await getProvenanceClients([app.id])).get(app.id)?.client_name).toBe('Renamed')
    expect(eviction).toHaveBeenCalledTimes(3)
  })

  it('shows staff verification, withdrawal and owner changes on the next provenance read', async () => {
    const owner = await createTestUserDirect()
    const admin = await createTestUserDirect()
    const { oauth_app: app } = await createOwnedOAuthApp(owner.id, {
      client_name: 'Reader',
      redirect_uris: [randomTestOAuthRedirectUri()],
      scopes: ['mcp.user:read'],
    })
    expect((await primeClient(app.id)).verified_at).toBeNull()
    await verifyOAuthClient(admin.id, app.id, app)
    expect((await primeClient(app.id)).verified_at).toBeTruthy()
    await unverifyOAuthClient(admin.id, app.id)
    expect((await primeClient(app.id)).verified_at).toBeNull()
    await verifyOAuthClient(admin.id, app.id, app)
    expect((await primeClient(app.id)).verified_at).toBeTruthy()
    await updateOwnedOAuthApp(owner.id, app.id, { redirect_uris: [randomTestOAuthRedirectUri()] })
    expect((await primeClient(app.id)).verified_at).toBeNull()
    await updateOwnedOAuthApp(owner.id, app.id, { client_name: 'Updated Reader' })
    expect((await getProvenanceClients([app.id])).get(app.id)?.client_name).toBe('Updated Reader')
  })

  it('refreshes the provenance name when a metadata document changes', async () => {
    const url = `https://client.example/${randomUUID()}/metadata.json`
    type MetadataFetch = Required<
      NonNullable<Parameters<typeof resolveClientIdMetadataDocument>[1]>
    >['safeFetch']
    const refresh = (name: string) =>
      resolveClientIdMetadataDocument(url, {
        safeFetch: async () =>
          Response.json(
            {
              client_id: url,
              client_name: name,
              grant_types: ['authorization_code', 'refresh_token'],
              redirect_uris: ['https://app.example/oauth/callback'],
              response_types: ['code'],
              scope: 'mcp.user:read',
              token_endpoint_auth_method: 'none',
            },
            { headers: { 'cache-control': 'no-store' } },
          ) as unknown as Awaited<ReturnType<MetadataFetch>>,
      })
    const client = await refresh('First')
    const id = client!.id
    expect((await primeClient(id)).client_name).toBe('First')
    await refresh('Second')
    expect((await getProvenanceClients([id])).get(id)?.client_name).toBe('Second')
  })
})
