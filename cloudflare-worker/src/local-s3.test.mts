import { describe, expect, it } from 'vitest'
import local from './local-s3.mts'
import type { Env, EdgeExecutionContext } from './types.mts'

describe('S3 defaults', () => {
  it('returns an ordinary 404 without the local launcher binding', async () => {
    const request = new Request('https://localhost:9000/__local/s3/local-user-exports/file')
    const response = await local.fetch(request, {} as Env, {} as EdgeExecutionContext)
    expect(response.status).toBe(404)
    expect(await response.text()).toBe('Not Found')
  })
})
