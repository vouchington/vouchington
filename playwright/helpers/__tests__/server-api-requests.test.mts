import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { findDuplicateApiRequests } from '@vouchington/playwright'
import { ServerApiRequests } from '../route-sweep/server-api-requests.mts'

describe('server API request recording', () => {
  it('counts only backend sends during the sweep and groups them by document ID', ({
    onTestFinished,
  }) => {
    const root = mkdtempSync(join(tmpdir(), 'server-api-'))
    onTestFinished(() => rmSync(root, { recursive: true }))
    const directory = join(root, 'requests')
    const client = new ServerApiRequests(directory)
    const sweep = new ServerApiRequests(directory)
    const first = randomUUID()
    const second = randomUUID()
    const backend = 'http://localhost:2900'
    const path = '/api/v1/posts?cursor=a'
    function send(id: string, origin = backend) {
      client.record(
        {
          headers: `GET ${path} HTTP/1.1\r\nX-Request-Id: ${id}\r\naccept: */*\r\n`,
          request: { origin, method: 'GET', path },
        },
        backend,
      )
    }

    send(first)
    sweep.enable()
    const warm = randomUUID()
    client.begin(warm)
    expect(sweep.take(warm)).toStrictEqual([])
    client.begin(first)
    client.begin(second)
    send(first)
    send(second)
    send(first, 'https://other.example')
    send(first)

    expect(sweep.take(second)).toStrictEqual([{ method: 'GET', url: path }])
    expect(findDuplicateApiRequests(sweep.take(first), {})).toStrictEqual([
      'GET /api/v1/posts?cursor=a ×2',
    ])
    expect(() => sweep.take(first)).toThrow('No server API requests recorded')
  })
})
