import type { ComponentProps, ReactNode } from 'react'
import type { PostsResponseBody } from '@/types/api-responses'
import { PostComments } from '@/components/posts/post-comments'
type CommentsProps = Omit<ComponentProps<typeof PostComments>, 'data'>

export async function StreamingComments({
  comments,
  props,
  error,
}: {
  comments: Promise<PostsResponseBody>
  props: CommentsProps
  error: ReactNode
}) {
  const data = await comments.catch(() => null)
  return data ? (
    <PostComments
      {...props}
      data={data}
    />
  ) : (
    error
  )
}
