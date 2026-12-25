import { act, fireEvent, screen, within } from '@testing-library/react'
import { vi } from 'vitest'
import { makeComment, makeData } from '@/test-helpers/components/comment-tree-fixtures'
import { navMockModule } from '@/test-helpers/next-navigation-mock'
import { previewMarkdown } from '@/lib/api/client/markdown'
import { deletePost, updatePost } from '@/lib/api/client/post-mutations'
import { fetchPostDescendants } from '@/lib/api/client/posts'
import { AuthProvider } from '@/lib/auth/auth-provider'
import { toClientAuthUser } from '@/lib/auth/client-auth-user'
import type { PostsResponseBody } from '@/types/api-responses'
import type { Post } from '@/types/posts'
import type { User } from '@/types/user'
import { CommentTree } from '@/components/comments/comment-tree'

vi.mock(import('next/navigation'), () => navMockModule)

vi.mock(import('@/lib/api/client/bookmarks'), () => ({
  bookmarkEntity: vi.fn<VitestLooseMock>().mockResolvedValue({}),
  unbookmarkEntity: vi.fn<VitestLooseMock>().mockResolvedValue(undefined),
}))

vi.mock(import('@/lib/api/client/posts'), async importOriginal => ({
  ...(await importOriginal()),
  fetchPostDescendants: vi.fn<VitestLooseMock>(),
}))

vi.mock(import('@/lib/api/client/posts-lock'), () => ({
  lockPost: vi.fn<VitestLooseMock>().mockResolvedValue(undefined),
  unlockPost: vi.fn<VitestLooseMock>().mockResolvedValue(undefined),
}))

vi.mock(import('@/lib/api/client/post-mutations'), () => ({
  createPost: vi.fn<VitestLooseMock>(),
  deletePost: vi.fn<VitestLooseMock>(),
  updatePost: vi.fn<VitestLooseMock>(),
}))

export const parent = makeComment('1', 'root-1', 'alice')
export const reply: Post = {
  ...makeComment('2', '1', 'bob'),
  markdown: 'Served text',
  can_edit_content: true,
  can_delete: true,
  can_lock: true,
}

/** A comment as the server holds it after a later write, which moves `updated_at`. */
export function written(post: Post, markdown: string, updatedAt: string): Post {
  return { ...post, markdown, updated_at: updatedAt }
}

/** The reply as an edit answers it: the API sends no permission flags with an edit. */
export function edited(markdown: string, updatedAt: string): Post {
  const { can_edit_content: _edit, can_delete: _delete, can_lock: _lock, ...post } = reply
  return written(post, markdown, updatedAt)
}

export function served(comments: Post[]): PostsResponseBody {
  return {
    ...makeData(comments),
    markdown_to_html: Object.fromEntries(comments.map(c => [c.id, `<p>${c.markdown}</p>`])),
  }
}

export function tree(data: PostsResponseBody) {
  return (
    <AuthProvider initialUser={toClientAuthUser({ id: 'user-1' } as User)}>
      <CommentTree
        data={data}
        rootPostId='root-1'
        rootPostType='discussion'
        rootLockedAt={null}
        isAdmin={false}
        hideDownCount={false}
      />
    </AuthProvider>
  )
}

const replyNode = () => screen.getAllByTestId('comment-node')[1]!
export const inReply = () => within(replyNode())

export async function reopenParent() {
  const [first] = screen.getAllByTestId('comment-collapse-button')
  await act(async () => {
    fireEvent.click(first!)
  })
  await act(async () => {
    fireEvent.click(screen.getAllByTestId('comment-collapse-button')[0]!)
  })
}

export async function saveReply(text: string) {
  fireEvent.click(inReply().getByRole('button', { name: 'Edit' }))
  fireEvent.change(inReply().getByRole('textbox'), { target: { value: text } })
  await act(async () => {
    fireEvent.click(inReply().getByRole('button', { name: 'Save' }))
  })
}

/** Every response is what the API would send for the reply above. */
export function resetCommentApis() {
  vi.clearAllMocks()
  localStorage.clear()
  vi.mocked(fetchPostDescendants).mockResolvedValue(served([]))
  vi.mocked(previewMarkdown).mockImplementation(async markdown => ({ html: `<p>${markdown}</p>` }))
  vi.mocked(updatePost).mockImplementation(async (_id, changes) => ({
    post: edited((changes as { markdown: string }).markdown, '2025-01-01T00:00:00Z'),
  }))
  vi.mocked(deletePost).mockResolvedValue(undefined as never)
}
