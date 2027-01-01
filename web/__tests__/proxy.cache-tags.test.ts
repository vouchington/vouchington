import {
  installProxyTestDoubles,
  mockNextResponseRewrite,
  makeRequest,
  resetProxyTestDoubles,
} from '@/test-helpers/proxy-session.mock-support'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import proxy from '../proxy'

describe('shared HTML cache tags', () => {
  let fetchMock: ReturnType<typeof installProxyTestDoubles>

  beforeEach(() => {
    fetchMock = installProxyTestDoubles()
  })

  afterEach(() => {
    resetProxyTestDoubles()
  })

  const cacheFill = (pathname: string) =>
    makeRequest({
      pathname,
      headers: { 'x-voucha-request-kind': 'cache-fill', 'cf-connecting-ip': '192.0.2.10' },
    }) as any

  it.each([
    ['/Data-Points', '/experiences'],
    ['/Data-Points/Create', '/experiences/create'],
    ['/Data-Point/MixedCase', '/experience/MixedCase'],
    ['/topic/MixedCase/Data-Points', '/topic/MixedCase/experiences'],
    ['/data-points?sort=new', '/experiences?sort=new'],
    ['/data-points/create?topic=bank', '/experiences/create?topic=bank'],
    ['/data-point/example', '/experience/example'],
    ['/data-point/example/comment/123', '/experience/example/comment/123'],
    ['/bank-account/example/data-points?after=1', '/bank-account/example/experiences?after=1'],
  ])('permanently redirects %s to %s', async (source, destination) => {
    const request = cacheFill(source)
    const response = await proxy(request)
    expect(response.status).toBe(308)
    expect(new URL(response.headers.get('location')!).href).toBe(
      new URL(destination, request.nextUrl.toString()).href,
    )
    expect(response.headers.get('cache-control')).toBe('public')
  })

  it.each(['/', '/posts', '/url/example', '/copyright/notices/example'])(
    'labels a signed-out fill for %s public',
    async path => {
      const response = await proxy(cacheFill(path))
      expect(response.headers.get('cache-control')).toBe('public')
    },
  )

  it('keeps unsubscribe tokens out of shared HTML', async () => {
    const request = cacheFill('/email/unsubscribe')
    request.nextUrl.searchParams.set('token', 'example')
    const response = await proxy(request)
    expect(response.headers.has('cache-control')).toBe(false)
  })

  it('leaves ordinary page requests to Next.js', async () => {
    const response = await proxy(makeRequest({ pathname: '/posts' }) as any)
    expect(response.headers.has('cache-control')).toBe(false)
  })

  it.each(['cookie', 'authorization', 'rsc'])('rejects fills carrying %s', async name => {
    const request = cacheFill('/explore')
    request.headers.set(name, '1')
    const response = await proxy(request)
    expect(response.headers.has('cache-control')).toBe(false)
  })

  it('forwards the visible author tag from the backend detail response', async () => {
    fetchMock.mockResolvedValueOnce(
      new Response('{}', { headers: { 'Cache-Tag': 'user:author-id' } }),
    )

    const response = await proxy(cacheFill('/discussion/post-id'))

    expect(fetchMock).toHaveBeenCalledWith(
      'http://localhost:2900/api/v1/posts/post-id',
      expect.objectContaining({
        method: 'HEAD',
        cache: 'no-store',
        headers: expect.objectContaining({ 'cf-connecting-ip': '192.0.2.10' }),
      }),
    )
    expect(response.headers.get('Cache-Tag')).toBe('user:author-id')
  })

  it('leaves anonymous posts untagged when the backend has no visible author', async () => {
    fetchMock.mockResolvedValueOnce(new Response('{}'))

    const response = await proxy(cacheFill('/review/post-id'))

    expect(response.headers.get('Cache-Tag')).toBeNull()
    expect(response.headers.get('Vary')).toBeNull()
  })

  it('decodes encoded route segments before identifying the post and re-encodes the ID', async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(null, { headers: { 'Cache-Tag': 'user:author-id' } }),
    )

    const response = await proxy(cacheFill('/%64iscussion/post%2Fid'))

    expect(fetchMock).toHaveBeenCalledWith(
      'http://localhost:2900/api/v1/posts/post%2Fid',
      expect.objectContaining({ method: 'HEAD' }),
    )
    expect(response.headers.get('Cache-Tag')).toBe('user:author-id')
  })
  it('renders a public missing post through the unmatched route without another lookup', async () => {
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 404 }))
    await proxy(cacheFill('/discussion/missing'))
    expect(mockNextResponseRewrite).toHaveBeenCalledWith(
      new URL('http://localhost/missing-post'),
      expect.objectContaining({ headers: { 'Cache-Control': 'public' } }),
    )
  })

  it('prevents a shared cache fill when the author dependency lookup fails', async () => {
    fetchMock.mockRejectedValueOnce(new Error('backend unavailable'))

    const response = await proxy(cacheFill('/discussion/post-id'))

    expect(response.headers.get('Vary')).toBe('*')
    expect(response.headers.has('cache-control')).toBe(false)
  })

  it('does not cache an HTML page after a backend detail failure', async () => {
    fetchMock.mockResolvedValueOnce(new Response('unavailable', { status: 503 }))

    const response = await proxy(cacheFill('/discussion/post-id'))

    expect(response.headers.get('Vary')).toBe('*')
    expect(response.headers.has('cache-control')).toBe(false)
  })

  it('rejects malformed or non-author origin cache tags', async () => {
    fetchMock.mockResolvedValueOnce(
      new Response('{}', { headers: { 'Cache-Tag': 'user:author-id,post:post-id' } }),
    )

    const response = await proxy(cacheFill('/discussion/post-id'))

    expect(response.headers.get('Cache-Tag')).toBeNull()
    expect(response.headers.get('Vary')).toBe('*')
    expect(response.headers.has('cache-control')).toBe(false)
  })

  it.each([
    ['/user/Alice', 'user:alice'],
    ['/user/alice/reviews', 'user:alice'],
    ['/landing/alice/links', 'user:alice'],
    ['/@alice', 'user:alice'],
    ['/@alice/links', 'user:alice'],
  ])('tags %s with the user it shows, without a backend request', async (path, tag) => {
    const response = await proxy(cacheFill(path))

    expect(response.headers.get('Cache-Tag')).toBe(tag)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it.each(['/user', '/topic/alice'])('leaves %s untagged', async path => {
    const response = await proxy(cacheFill(path))
    expect(response.headers.get('Cache-Tag')).toBeNull()
  })

  it('does not request a dependency outside a post detail cache fill', async () => {
    await proxy(makeRequest({ pathname: '/discussion/post-id' }) as any)
    await proxy(cacheFill('/discussion/post-id/edit'))

    expect(fetchMock).not.toHaveBeenCalled()
  })
})
