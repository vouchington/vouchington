'use client'

import Link from 'next/link'
import { cn } from '@/lib/utils'
import { PostContentText } from '@/components/posts/post-content-text'
import type { ModerationReportTargetContent } from '@/lib/api/client/reports-contracts'
import { useTranslations } from '@/lib/i18n/use-translations'

export function ReportTargetContent({
  fallback,
  targetContent,
}: {
  fallback: string
  targetContent: ModerationReportTargetContent | null
}) {
  const t = useTranslations()
  if (!targetContent?.text) return fallback
  return (
    <>
      {targetContent.kind === 'comment'
        ? t('extracted.comments.commentPermalink.commentOnTitle_02b6af38', { title: '' })
        : null}
      <PostContentText
        as='span'
        content={targetContent}
      />
    </>
  )
}

export function ReportTargetPreview({
  targetContent,
  href,
  className,
}: {
  className?: string
  targetContent: ModerationReportTargetContent | null
  href: string | null
}) {
  const t = useTranslations()
  const preview = targetContent?.preview
  if (!preview) return null
  return (
    <p className={cn('wrap-anywhere whitespace-pre-wrap text-sm', className)}>
      <PostContentText
        as='bdi'
        content={preview}
      />
      {preview.truncated && href ? (
        <>
          {' '}
          <Link
            className='underline'
            href={href}
            prefetch={false}
          >
            {t('extracted.posts.postAuthorAside.readMore_50290b5b')}
          </Link>
        </>
      ) : null}
    </p>
  )
}
