import {
  installProxyTestDoubles,
  makeRequest,
  resetProxyTestDoubles,
} from '@/test-helpers/proxy-session.mock-support'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import proxy from '../proxy'

describe('post detail HTML cache dependencies', () => {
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
    ['/', 'home'],
    ['/explore', '1'],
    ['/plans', '1'],
  ])('acknowledges an anonymous document fill for %s', async (path, expected) => {
    const response = await proxy(cacheFill(path))
    expect(response.headers.get('x-voucha-public-document')).toBe(expected)
  })

  it.each([
    '/posts',
    '/articles',
    '/web-search',
    '/topic/travel/news',
    '/source/news/latest',
    '/explore/ai',
    '/login',
    '/my/profile',
    '/admin',
    '/unknown-page',
    '/topic/travel/posts',
    '/experiences',
    '/communities/travel',
  ])('does not acknowledge a fill for %s', async path => {
    const response = await proxy(cacheFill(path))
    expect(response.headers.has('x-voucha-public-document')).toBe(false)
  })

  it.each(['cookie', 'authorization', 'rsc'])('rejects fills carrying %s', async name => {
    const request = cacheFill('/')
    request.headers.set(name, '1')
    const response = await proxy(request)
    expect(response.headers.has('x-voucha-public-document')).toBe(false)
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
    expect(response.headers.has('x-voucha-public-document')).toBe(false)
  })

  it('leaves anonymous posts untagged when the backend has no visible author', async () => {
    fetchMock.mockResolvedValueOnce(new Response('{}'))

    const response = await proxy(cacheFill('/review/post-id'))

    expect(response.headers.get('Cache-Tag')).toBeNull()
    expect(response.headers.get('Vary')).toBeNull()
    expect(response.headers.has('x-voucha-public-document')).toBe(false)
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

  it('prevents a shared cache fill when the author dependency lookup fails', async () => {
    fetchMock.mockRejectedValueOnce(new Error('backend unavailable'))

    const response = await proxy(cacheFill('/discussion/post-id'))

    expect(response.headers.get('Vary')).toBe('*')
    expect(response.headers.has('x-voucha-public-document')).toBe(false)
  })

  it('does not cache an HTML page after a non-OK backend detail lookup', async () => {
    fetchMock.mockResolvedValueOnce(new Response('missing', { status: 404 }))

    const response = await proxy(cacheFill('/discussion/post-id'))

    expect(response.headers.get('Vary')).toBe('*')
  })

  it('rejects malformed or non-author origin cache tags', async () => {
    fetchMock.mockResolvedValueOnce(
      new Response('{}', { headers: { 'Cache-Tag': 'user:author-id,post:post-id' } }),
    )

    const response = await proxy(cacheFill('/discussion/post-id'))

    expect(response.headers.get('Cache-Tag')).toBeNull()
    expect(response.headers.get('Vary')).toBe('*')
  })

  it('does not request a dependency outside a post detail cache fill', async () => {
    await proxy(makeRequest({ pathname: '/discussion/post-id' }) as any)
    await proxy(cacheFill('/discussion/post-id/edit'))

    expect(fetchMock).not.toHaveBeenCalled()
  })
})
