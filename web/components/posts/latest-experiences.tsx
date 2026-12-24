import Link from 'next/link'
import type { Translator } from '@ts-shared/ui-messages'
import {
  experienceCreateHref,
  experienceListHref,
} from '@ts-shared/route-classification/experience-links'
import { latestExperiencesCopy } from '@ts-shared/route-classification/latest-experiences'
import { PostContentText } from '@/components/posts/post-content-text'
import { TimeAgo } from '@/components/shared/time-ago'
import { buildLoginHref } from '@/lib/auth/login-url'
import { getPostPath } from '@/lib/post-helpers'
import type { PostsResponseBody } from '@/types/api-responses'

export function LatestExperiences({
  data,
  template,
  isAuthenticated,
  t,
}: {
  data: PostsResponseBody
  template: string
  isAuthenticated: boolean
  t: Translator
}) {
  const copy = latestExperiencesCopy(t)
  const posts = data.results.flatMap(({ id }) => {
    const post = data.posts[id]
    return post && !data.bookmarks?.[id]?.hide ? [post] : []
  })
  const createHref = experienceCreateHref(template)

  return (
    <section
      className='space-y-3'
      data-pw='latest-experiences'
    >
      <h2 className='text-xl font-semibold'>{copy.heading}</h2>
      {data.results.length === 0 ? (
        <p className='text-muted-foreground'>
          {copy.empty}{' '}
          <Link
            className='text-primary underline underline-offset-4'
            href={isAuthenticated ? createHref : buildLoginHref({ next: createHref })}
            prefetch={false}
          >
            {copy.shareFirst}
          </Link>
        </p>
      ) : (
        <>
          <ul className='grid gap-3 md:grid-cols-3'>
            {posts.map(post => (
              <li
                key={post.id}
                className='space-y-1 rounded-xl border border-border p-4'
              >
                <Link
                  className='font-medium break-words underline-offset-4 hover:underline'
                  href={getPostPath('experience', post)}
                  prefetch={false}
                >
                  <PostContentText
                    as='span'
                    content={{ ...post, text: post.title }}
                    fallback={t('shared.untitledPost.experience')}
                  />
                </Link>
                <p className='text-sm text-muted-foreground'>
                  <TimeAgo date={post.created_at} />
                </p>
              </li>
            ))}
          </ul>
          <Link
            className='inline-block py-1 text-sm text-primary underline-offset-4 hover:underline'
            href={experienceListHref(template)}
            prefetch={false}
          >
            {copy.viewAll}
          </Link>
        </>
      )}
    </section>
  )
}
