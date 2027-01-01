import Link from 'next/link'
import dynamic from 'next/dynamic'
import type { Post } from '@/types/posts'
import { getPostPath } from '@/lib/post-helpers'
import { PostContentText } from '@/components/posts/post-content-text'
import { useTranslations } from '@/lib/i18n/use-translations'
import { untitledPost } from './untitled-post'

// ast-grep-ignore: no-dynamic-server-components -- target component has 'use client'
const FollowerShareActions = dynamic(() =>
  import('@/components/shared/follower-share-actions').then(mod => mod.FollowerShareActions),
)

export function PostCardTitle({
  commentHref,
  ownerUserId,
  post,
  routePath,
  view,
  shareable,
  hideBookmarkActions = false,
}: {
  ownerUserId?: string | null
  post: Post
  routePath: string
  commentHref?: string
  view: 'card' | 'compact'
  shareable: boolean
  hideBookmarkActions?: boolean
}) {
  const t = useTranslations()
  const trimmedTitle = post.title?.trim()
  const hasAuthoredTitle = Boolean(trimmedTitle)
  const title = hasAuthoredTitle ? trimmedTitle : t(untitledPost[post.post_type])
  const shareActions = (
    <FollowerShareActions
      entityType='post'
      entityId={post.slug ?? post.id}
      ownerUserId={ownerUserId}
      hidden={!shareable}
      compact
    />
  )
  if (view === 'card') {
    return (
      <div className='relative z-10'>
        <Link
          prefetch={false}
          href={commentHref ?? getPostPath(routePath, post)}
          className='block after:absolute after:inset-0 after:z-0 after:content-[""] hover:underline'
          data-shortcut-item=''
          data-pw='post-card-title-link'
        >
          <PostContentText
            as='h2'
            className={`text-base font-semibold leading-snug${shareable ? ' pr-14' : ''}`}
            content={
              hasAuthoredTitle
                ? {
                    text: trimmedTitle,
                    declared_language: post.declared_language,
                    lingua_rs_detected_language: post.lingua_rs_detected_language,
                  }
                : null
            }
            fallback={title}
          />
        </Link>
      </div>
    )
  }
  return (
    <div className='relative z-10 flex items-start justify-between gap-2'>
      <Link
        prefetch={false}
        href={commentHref ?? getPostPath(routePath, post)}
        className='block after:absolute after:inset-0 after:z-0 after:content-[""] hover:underline'
        data-shortcut-item=''
      >
        <PostContentText
          as='h2'
          className='text-base font-semibold leading-snug'
          content={
            hasAuthoredTitle
              ? {
                  text: trimmedTitle,
                  declared_language: post.declared_language,
                  lingua_rs_detected_language: post.lingua_rs_detected_language,
                }
              : null
          }
          fallback={title}
        />
      </Link>
      {!hideBookmarkActions && <div className='relative z-20 shrink-0'>{shareActions}</div>}
    </div>
  )
}
