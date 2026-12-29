import { once } from 'node:events'
import { createServer } from 'node:http'
import { describe, expect, it, vi } from 'vitest'

describe('media delivery clients on a local setup', () => {
  it('sends the registry write and invalidation to the stand-in the preload supplies', async ({
    onTestFinished,
  }) => {
    const requests: string[] = []
    const server = createServer((req, res) => {
      requests.push(`${req.method} ${req.url}`)
      req.resume()
      // A client error ends the call without retries; only the destination is under test.
      res.writeHead(400).end()
    })
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    onTestFinished(() => {
      server.closeAllConnections()
      server.close()
      vi.unstubAllGlobals()
    })
    const address = server.address()
    if (!address || typeof address === 'string') throw new Error('Stand-in unavailable')
    const config = {
      endpoint: `http://127.0.0.1:${address.port}`,
      region: 'us-east-1',
      credentials: { accessKeyId: 'local', secretAccessKey: 'local' },
    }
    vi.stubGlobal('vouchaLocalMediaDelivery', { dynamoDb: config, cloudFront: config })
    // The clients are memoized per module, so take a copy no other file has used.
    vi.resetModules()
    const { putMediaDeliveryRegistryRecord, invalidateMediaDeliveryPath } =
      await import('./media-delivery-registry.mts')
    const env = {
      MEDIA_DELIVERY_REGISTRY_TABLE: 'local-registry',
      MEDIA_DELIVERY_REGISTRY_REGION: 'us-east-1',
      MEDIA_DELIVERY_CLOUDFRONT_DISTRIBUTION_ID: 'LOCALDISTRIBUTION',
    }

    await expect(
      putMediaDeliveryRegistryRecord({ deliveryKey: 'key', state: 'allow', generation: '1' }, env),
    ).rejects.toThrow(Error)
    await expect(invalidateMediaDeliveryPath('/key', env)).rejects.toThrow(Error)

    expect(requests).toEqual([
      'POST /',
      'POST /2020-05-31/distribution/LOCALDISTRIBUTION/invalidation',
    ])
  })
})
