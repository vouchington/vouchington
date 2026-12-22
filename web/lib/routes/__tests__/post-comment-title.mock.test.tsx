import '@/test-helpers/i18n/mock-json-messages'
import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { getPostAncestors, getPostDescendants } from '@/lib/api/server'
import { createPostSchema } from '@/lib/seo/post-schema'
import { basePost, emptyDescendants } from '@/test-helpers/lib/routes/post-detail-fixtures'
import { createCommentPermalinkPage } from '../post-comment-factories'

vi.mock(import('@/lib/api/server'), () => ({
  getPostAncestors: vi.fn<VitestLooseMock>(),
  getPostDescendants: vi.fn<VitestLooseMock>(),
}))
vi.mock(import('@/lib/auth/get-current-user'), () => ({ getCurrentUser: async () => null }))
vi.mock(import('@/lib/i18n/get-resolved-ui-locale'), () => ({
  getResolvedUiLocale: async () => 'es' as const,
}))
vi.mock(import('@/lib/seo/post-schema'), () => ({
  createPostSchema: vi.fn<VitestLooseMock>(() => ({})),
}))
vi.mock(
  import('@/components/seo/anonymous-structured-data-script'),
  () =>
    ({
      AnonymousStructuredDataScript: () => null,
    }) as unknown as typeof import('@/components/seo/anonymous-structured-data-script'),
)
vi.mock(import('@/components/posts/post-comments'), () => ({ PostComments: () => <div /> }))
vi.mock(import('@/components/comments/comment-permalink'), () => ({
  CommentPermalink: () => <div />,
}))

describe('comment page titles', () => {
  const page = createCommentPermalinkPage('discussion', 'discussion')

  it.each([
    ['', 'Debate sin título'],
    ['A reader’s title', 'A reader’s title'],
  ])('names the comment page in Spanish for post title "%s"', async (title, postName) => {
    const rootPost = { ...basePost, post_type: 'discussion' as const, title }
    vi.mocked(getPostDescendants).mockResolvedValue(emptyDescendants as never)
    vi.mocked(getPostAncestors).mockResolvedValue({
      ...emptyDescendants,
      results: [{ id: rootPost.id }, { id: 'comment-1' }],
      posts: {
        [rootPost.id]: rootPost,
        'comment-1': { ...basePost, id: 'comment-1', post_type: 'comment', title: null },
      },
    } as never)
    const params = Promise.resolve({ id: rootPost.id, commentId: 'comment-1' })
    const expected = `Comentario en ${postName}`

    const metadata = await page.generateMetadata({ params })
    render(await page.default({ params }))

    expect(metadata.title).toBe(expected)
    expect(createPostSchema).toHaveBeenLastCalledWith(expect.objectContaining({ title: expected }))
    const breadcrumbs = screen.getByRole('navigation')
    expect(breadcrumbs).toHaveTextContent(postName)
    expect(breadcrumbs).toHaveTextContent(/Comentario$/)
  })
})
