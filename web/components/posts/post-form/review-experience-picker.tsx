'use client'

import { ListContinuation } from '@/components/shared/list-continuation'
import { useEffect, useId, useRef, useState } from 'react'
import type { ReviewLinkedExperience } from '@voucha/types/entities/experience'
import { Button } from '@/components/ui/button'
import { CheckboxCard } from '@/components/ui/checkbox-card'
import { useContentLimits } from '@/hooks/use-content-limits'
import { fetchPosts } from '@/lib/api/client/posts'
import { useOptionalAuth } from '@/lib/auth/context'
import { useTranslations } from '@/lib/i18n/use-translations'
import onError from '@/lib/on-error'
import { PostContentText } from '../post-content-text'

export function ReviewExperiencePicker({
  isAnonymous,
  selected,
  saved,
  preservedLinkCount = 0,
  onChange,
}: {
  isAnonymous: boolean
  selected: ReviewLinkedExperience[]
  saved?: readonly ReviewLinkedExperience[]
  preservedLinkCount?: number
  onChange: (experiences: ReviewLinkedExperience[]) => void
}) {
  const t = useTranslations()
  const pickerId = useId()
  const userId = useOptionalAuth()?.currentUser?.id
  const maxLinks = useContentLimits()?.review_experience_links_max_items
  const [candidates, setCandidates] = useState<ReviewLinkedExperience[]>([])
  const [after, setAfter] = useState<string | null | undefined>()
  const [loading, setLoading] = useState(false)
  const requestRef = useRef<AbortController | null>(null)
  useEffect(() => () => requestRef.current?.abort(), [])
  if (!userId) return null
  const experiences = new Map(
    [...(saved ?? []), ...selected, ...candidates].map(item => [item.id, item]),
  )
  const selectedIds = new Set(selected.map(item => item.id))
  const hasRoom = maxLinks === undefined || selected.length + preservedLinkCount < maxLinks

  async function handleLoadMore() {
    if (requestRef.current || after === null) return
    const controller = new AbortController()
    requestRef.current = controller
    setLoading(true)
    try {
      const page = await fetchPosts({
        creator: userId,
        post_types: ['experience'],
        sort: 'new',
        time_range: 'all',
        after,
        signal: controller.signal,
      })
      if (controller.signal.aborted) return
      const matches = page.results.flatMap(({ id }) => {
        const post = page.posts[id]
        return post && post.is_anonymous === isAnonymous ? [post] : []
      })
      setCandidates(previous => [...previous, ...matches])
      setAfter(page.page_info.has_next_page ? page.page_info.end_cursor : null)
    } catch (err) {
      if (!controller.signal.aborted) {
        onError(err, { fallback: t('extracted.posts.reviewLinkedExperiences.loadFailed') })
      }
    } finally {
      requestRef.current = null
      if (!controller.signal.aborted) setLoading(false)
    }
  }

  return (
    <fieldset className='space-y-2'>
      <legend className='font-medium'>{t('extracted.posts.reviewLinkedExperiences.title')}</legend>
      <p className='text-sm text-muted-foreground'>
        {t('extracted.posts.reviewLinkedExperiences.matchAnonymity')}
      </p>
      {Array.from(experiences.values(), experience => (
        <CheckboxCard
          key={experience.id}
          id={`${pickerId}-${experience.id}`}
          className='p-2'
          checked={selectedIds.has(experience.id)}
          disabled={!hasRoom && !selectedIds.has(experience.id)}
          onCheckedChange={checked =>
            onChange(
              checked
                ? [...selected, experience]
                : selected.filter(item => item.id !== experience.id),
            )
          }
          label={
            <PostContentText
              as='span'
              content={{
                text: experience.title,
                lingua_rs_detected_language: experience.lingua_rs_detected_language,
              }}
              fallback={t('extracted.posts.reviewLinkedExperiences.untitled')}
            />
          }
        />
      ))}
      {after === null && experiences.size === 0 && (
        <p className='text-sm text-muted-foreground'>
          {t('extracted.posts.reviewLinkedExperiences.empty')}
        </p>
      )}
      <ListContinuation isShown={after !== null}>
        <Button
          type='button'
          variant='outline'
          disabled={loading}
          onClick={handleLoadMore}
        >
          {loading
            ? t('extracted.shared.paginatedListFooter.loading_ba3bbbe1')
            : after === undefined
              ? t('extracted.posts.reviewLinkedExperiences.choose')
              : t('extracted.shared.paginatedListFooter.loadMore_ac8991ef')}
        </Button>
      </ListContinuation>
    </fieldset>
  )
}
