import '@/test-helpers/i18n/mock-json-messages'
import { describe, expect, it, vi } from 'vitest'
import { getPost } from '@/lib/api/server'
import { basePost, basePostResponse } from '@/test-helpers/lib/routes/post-detail-fixtures'
import { buildPostDetailMetadata } from '../post-detail-metadata'

vi.mock(import('@/lib/api/server'), () => ({ getPost: vi.fn<VitestLooseMock>() }))
vi.mock(import('@/lib/i18n/get-resolved-ui-locale'), () => ({
  getResolvedUiLocale: async () => 'es' as const,
}))

describe('buildPostDetailMetadata', () => {
  it.each([
    ['   ', 'Debate sin título'],
    ['A reader’s title', 'A reader’s title'],
  ])('builds Spanish post metadata for title "%s"', async (title, expected) => {
    const post = { ...basePost, post_type: 'discussion' as const, title }
    vi.mocked(getPost).mockResolvedValue({ ...basePostResponse, post } as never)

    const metadata = await buildPostDetailMetadata({
      id: post.id,
      postType: post.post_type,
      slug: 'discussion',
    })

    expect(metadata.title).toBe(expected)
  })
})
