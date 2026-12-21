import * as Sentry from '@sentry/nextjs'
import type { ComponentProps, ReactNode } from 'react'
import { getPostDescendants } from '@/lib/api/server'
import { PostComments } from '@/components/posts/post-comments'
type CommentsProps = Omit<ComponentProps<typeof PostComments>, 'data'>

export async function StreamingComments({
  sourceId,
  props,
  error,
}: {
  sourceId: string
  props: CommentsProps
  error: ReactNode
}) {
  const data = await getPostDescendants(sourceId).catch((err: unknown) => {
    Sentry.captureException(err, { tags: { context: 'post-comments' } })
    return null
  })
  return data ? (
    <PostComments
      {...props}
      data={data}
    />
  ) : (
    error
  )
}
