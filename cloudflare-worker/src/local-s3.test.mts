import { describe, expect, it, vi } from 'vitest'
import local from './local-s3.mts'
import type { Env, EdgeExecutionContext } from './types.mts'

describe('S3 defaults', () => {
  it('returns an ordinary 404 without the local launcher binding', async () => {
    const request = new Request('https://localhost:9000/__local/s3/local-user-exports/file')
    const response = await local.fetch(request, {} as Env, {} as EdgeExecutionContext)
    expect(response.status).toBe(404)
    expect(await response.text()).toBe('Not Found')
  })

  it.each([{ PRODUCTION: 'true' }, { ENVIRONMENT: 'staging' }])(
    'refuses deployed bindings %j',
    async flags => {
      const request = new Request('https://localhost:9000/__local/s3/local-user-exports/file')
      const response = await local.fetch(
        request,
        { ...flags, LOCAL_S3_PORT: '9297' } as Env & { LOCAL_S3_PORT: string },
        {} as EdgeExecutionContext,
      )
      expect(response.status).toBe(404)
    },
  )

  it('streams the original path, query and signed headers without forwarding cookies', async ({
    onTestFinished,
  }) => {
    const send = vi.fn<typeof fetch>().mockResolvedValue(new Response('stored'))
    vi.stubGlobal('fetch', send)
    onTestFinished(() => {
      vi.unstubAllGlobals()
    })
    const path = '/local-image-uploads/example%20file?part=a%2Fb'
    const request = new Request(`https://localhost:9000/__local/s3${path}`, {
      method: 'PUT',
      body: 'png',
      headers: { 'content-type': 'image/png', 'content-length': '3', cookie: 'ignored' },
    })
    const response = await local.fetch(
      request,
      { LOCAL_S3_PORT: '9297' } as Env & { LOCAL_S3_PORT: string },
      {} as EdgeExecutionContext,
    )
    const [url, options] = send.mock.calls[0]!
    expect(url).toBe(`http://127.0.0.1:9297${path}`)
    expect(options?.method).toBe('PUT')
    expect(options?.body).toBe(request.body)
    expect(options?.redirect).toBe('manual')
    expect(Object.fromEntries(new Headers(options?.headers))).toEqual({
      'content-length': '3',
      'content-type': 'image/png',
    })
    expect(await response.text()).toBe('stored')
  })
})
