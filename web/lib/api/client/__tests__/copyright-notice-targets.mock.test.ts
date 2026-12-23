import { afterEach, describe, expect, it, vi } from 'vitest'
import { createTranslator } from '@ts-shared/ui-messages'
import { loadJsonMessages } from '@/lib/i18n/load-json-messages'

vi.mock(
  import('../instance'),
  () =>
    ({
      clientApi: { get: vi.fn<VitestLooseMock>() },
    }) as unknown as typeof import('../instance'),
)

import { clientApi } from '../instance'
import { resolveCopyrightNoticeTargets } from '../copyright-notice-targets'

const mockGet = vi.mocked(clientApi.get)

const t = createTranslator('en', await loadJsonMessages('en'))

describe('resolveCopyrightNoticeTargets', () => {
  afterEach(() => vi.clearAllMocks())

  it('resolves a canonical Vouchington post URL into hosted image choices', async () => {
    mockGet.mockResolvedValueOnce({ post: { id: 'post-1' } }).mockResolvedValueOnce({
      images: [{ image_id: 'image-1', order_index: 0, caption: 'Photo' }],
    })
    await expect(
      resolveCopyrightNoticeTargets('https://voucha.ai/discussion/hosted-material', t),
    ).resolves.toEqual([
      {
        surface: 'post-image',
        post_id: 'post-1',
        image_id: 'image-1',
        target_url: 'https://voucha.ai/discussion/hosted-material',
        order_index: 0,
        caption: 'Photo',
      },
    ])
    expect(mockGet).toHaveBeenCalledWith('/api/v1/posts/hosted-material')
    expect(mockGet).toHaveBeenCalledWith('/api/v1/posts/hosted-material/images')
  })

  it('resolves a canonical Vouchington story URL into hosted image choices', async () => {
    mockGet.mockResolvedValueOnce({ post: { id: 'story-1' } }).mockResolvedValueOnce({
      images: [{ image_id: 'image-1', order_index: 0, caption: 'Photo' }],
    })
    await expect(
      resolveCopyrightNoticeTargets('https://voucha.ai/story/hosted-material', t),
    ).resolves.toEqual([
      {
        surface: 'post-image',
        post_id: 'story-1',
        image_id: 'image-1',
        target_url: 'https://voucha.ai/story/hosted-material',
        order_index: 0,
        caption: 'Photo',
      },
    ])
    expect(mockGet).toHaveBeenCalledWith('/api/v1/posts/hosted-material')
    expect(mockGet).toHaveBeenCalledWith('/api/v1/posts/hosted-material/images')
  })

  it('rejects incomplete, foreign, and empty hosted-use URLs', async () => {
    await expect(resolveCopyrightNoticeTargets('not a url', t)).rejects.toThrow(
      'Enter the full URL of the Vouchington page containing the image.',
    )
    await expect(
      resolveCopyrightNoticeTargets('https://example.test/discussion/hosted-material', t),
    ).rejects.toThrow('Enter a canonical Vouchington page URL without a query or fragment.')
    await expect(
      resolveCopyrightNoticeTargets('https://voucha.ai/discussion/hosted-material?ref=1', t),
    ).rejects.toThrow('Enter a canonical Vouchington page URL without a query or fragment.')
    await expect(resolveCopyrightNoticeTargets('https://voucha.ai/groups/slug', t)).rejects.toThrow(
      'Enter the URL of a supported Vouchington page.',
    )
    await expect(
      resolveCopyrightNoticeTargets('https://voucha.ai/toString/hosted-material', t),
    ).rejects.toThrow('Enter the URL of a supported Vouchington page.')
    await expect(
      resolveCopyrightNoticeTargets('https://voucha.ai/discussion/foo%5Cbar', t),
    ).rejects.toThrow('Enter the URL of a supported Vouchington page.')
    mockGet.mockResolvedValueOnce({ post: { id: 'post-1' } }).mockResolvedValueOnce({ images: [] })
    await expect(
      resolveCopyrightNoticeTargets('https://voucha.ai/article/empty-post', t),
    ).rejects.toThrow('This hosted use does not have any available images.')
  })

  it('tells a page with no images apart from a link that is not a Vouchington page', async () => {
    mockGet.mockResolvedValueOnce({ post: { id: 'post-1' } }).mockResolvedValueOnce({ images: [] })
    await expect(
      resolveCopyrightNoticeTargets('https://voucha.ai/discussion/no-images', t),
    ).rejects.toMatchObject({ reason: 'no-images' })
    await expect(resolveCopyrightNoticeTargets('not a url', t)).rejects.toMatchObject({
      reason: 'invalid-url',
    })
  })
})
