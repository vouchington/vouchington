'use client'

import Link from 'next/link'
import { RotateCcw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { PostContentText } from '@/components/posts/post-content-text'
import { getCanonicalPostPath } from '@/lib/post-helpers'
import { useTranslations } from '@/lib/i18n/use-translations'
import type { ModlogPostView } from '@/types/api-responses'

interface Props {
  post: ModlogPostView
  /** The rule line for an automod entry. Null text means the wording of that time is not recorded. */
  automodRule: { rule_text: string | null } | undefined
  offersReinstate: boolean
  reinstating: boolean
  onReinstate: (sourceKey: string) => void
}

export function CommunityModlogPost({
  post,
  automodRule,
  offersReinstate,
  reinstating,
  onReinstate,
}: Props) {
  const t = useTranslations()
  const sourceKey = offersReinstate ? post.reinstate_source_key : null
  return (
    <div
      className='mt-2 flex flex-wrap items-center gap-2'
      data-pw='community-modlog-post'
    >
      <div className='min-w-0 flex-1'>
        <CommunityModlogPostTitle post={post} />
        {automodRule ? (
          <p className='truncate text-muted-foreground'>
            {automodRule.rule_text
              ? t('extracted.communities.modQueuePosts.automodRule_2a7d4b18', {
                  rule: automodRule.rule_text,
                })
              : t('moderation.modlog.automodActed')}
          </p>
        ) : null}
      </div>
      {sourceKey ? (
        <Button
          type='button'
          variant='outline'
          size='sm'
          disabled={reinstating}
          onClick={() => onReinstate(sourceKey)}
          data-focus-action='reinstate'
          data-pw='community-modlog-reinstate'
        >
          <RotateCcw className='size-4' />
          {t('extracted.communities.communityAutomodReviewAction.reinstate_67cbd550')}
        </Button>
      ) : null}
    </div>
  )
}

function CommunityModlogPostTitle({ post }: { post: ModlogPostView }) {
  const t = useTranslations()
  const isComment = post.post_type === 'comment'
  if (post.title_state === 'deleted') {
    return (
      <p className='text-muted-foreground'>
        {isComment ? t('moderation.modlog.commentDeleted') : t('moderation.modlog.postDeleted')}
      </p>
    )
  }
  if (post.title_state === 'unavailable') {
    return (
      <p className='text-muted-foreground'>
        {isComment
          ? t('moderation.modlog.commentUnavailable')
          : t('moderation.modlog.postUnavailable')}
      </p>
    )
  }
  const title = (
    <PostContentText
      as='span'
      content={{
        text: post.title,
        declared_language: post.declared_language,
        lingua_rs_detected_language: post.lingua_rs_detected_language,
      }}
      fallback={
        isComment
          ? t('moderation.modlog.comment')
          : t('extracted.communities.communityAutomodReviewAction.untitledPost_45419482')
      }
    />
  )
  const href = post.can_open ? modlogPostPath(post) : null
  if (!href) return <p className='truncate font-medium'>{title}</p>
  return (
    <Link
      className='block truncate font-medium underline-offset-4 hover:underline'
      href={href}
    >
      {title}
    </Link>
  )
}

function modlogPostPath(post: ModlogPostView): string | null {
  if (post.post_type !== 'comment') return getCanonicalPostPath(post)
  if (!post.root_post_id || !post.root_post_type) return null
  const root = { id: post.root_post_id, post_type: post.root_post_type, slug: post.root_slug }
  return `${getCanonicalPostPath(root)}/comment/${post.id}`
}
