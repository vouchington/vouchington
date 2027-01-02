import { listenOnLoopbackEphemeralPort } from '@voucha/test-helpers/ephemeral-listener'
import { once } from 'node:events'
import { createServer, type IncomingHttpHeaders, type Server } from 'node:http'
import { text } from 'node:stream/consumers'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  commitS3TableUpdate,
  IcebergCommitConflictError,
  IcebergCommitError,
} from './s3tables-iceberg.mts'

const input = {
  tableBucketARN: 'arn:aws:s3tables:us-west-2:test-account:bucket/analytics-test',
  namespace: 'analytics',
  name: 'web_click',
  commit: {
    requirements: [{ type: 'assert-current-schema-id', 'current-schema-id': 0 }],
    updates: [{ action: 'set-current-schema', 'schema-id': -1 }],
  },
}

describe('commitS3TableUpdate', () => {
  let server: Server | undefined

  beforeEach(() => {
    vi.stubEnv('AWS_PROFILE', undefined)
    vi.stubEnv('AWS_ACCESS_KEY_ID', 'test-access-key-id')
    vi.stubEnv('AWS_SECRET_ACCESS_KEY', 'test-secret-access-key')
  })

  afterEach(async () => {
    vi.unstubAllEnvs()
    if (!server) return
    const closed = once(server, 'close')
    server.close()
    await closed
    server = undefined
  })

  async function respondWith(status: number, body: string) {
    const requests: Array<{
      method?: string
      url?: string
      headers: IncomingHttpHeaders
      body: string
    }> = []
    server = createServer((req, res) => {
      void text(req).then(received => {
        requests.push({ method: req.method, url: req.url, headers: req.headers, body: received })
        res.writeHead(status, { connection: 'close' }).end(body)
      })
    })
    const { host, port } = await listenOnLoopbackEphemeralPort(server)
    return { requests, endpoint: `http://${host === '::1' ? '[::1]' : host}:${port}` }
  }

  it('posts the signed commit to the table, with the bucket ARN as one path segment', async () => {
    const { requests, endpoint } = await respondWith(200, '{}')

    await commitS3TableUpdate(input, { endpoint })

    expect(requests).toEqual([
      expect.objectContaining({
        method: 'POST',
        url: '/iceberg/v1/arn%3Aaws%3As3tables%3Aus-west-2%3Atest-account%3Abucket%2Fanalytics-test/namespaces/analytics/tables/web_click',
        headers: expect.objectContaining({
          authorization: expect.stringMatching(
            /^AWS4-HMAC-SHA256 Credential=test-access-key-id\/\d{8}\/us-west-2\/s3tables\/aws4_request, SignedHeaders=content-type;host;/,
          ),
        }),
        body: JSON.stringify(input.commit),
      }),
    ])
  })

  it('tells a conflict apart from any other failure', async () => {
    const conflict = await respondWith(409, 'requirement failed')
    await expect(
      commitS3TableUpdate(input, { endpoint: conflict.endpoint }),
    ).rejects.toBeInstanceOf(IcebergCommitConflictError)
  })

  it('names the table, status and reason of a refused commit', async () => {
    const denied = await respondWith(403, 'not authorized')
    const error = await commitS3TableUpdate(input, { endpoint: denied.endpoint }).catch(
      (err: unknown) => err,
    )
    expect(error).toBeInstanceOf(IcebergCommitError)
    expect(error).not.toBeInstanceOf(IcebergCommitConflictError)
    expect(error).toMatchObject({
      table: 'analytics.web_click',
      statusCode: 403,
      reason: 'not authorized',
    })
  })
})
