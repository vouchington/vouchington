'use client'

import { useTranslations } from '@/lib/i18n/use-translations'
import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import { archivePost, unarchivePost } from '@/lib/api/client/post-mutations'
import { toastError } from '@/lib/on-error'

interface PostArchiveButtonProps {
  postIdOrSlug: string
  archivedAt: string | null
}

export function PostArchiveButton({ postIdOrSlug, archivedAt }: PostArchiveButtonProps) {
  const t = useTranslations()
  const { refresh } = useRouter()
  const archiveKey = `${postIdOrSlug}:${archivedAt ?? ''}`
  const [archiveState, setArchiveState] = useState(() => ({
    key: archiveKey,
    isArchived: archivedAt != null,
  }))
  const [isPending, setIsPending] = useState(false)
  const isArchived = archiveState.key === archiveKey ? archiveState.isArchived : archivedAt != null

  const handleToggle = async () => {
    if (isPending) return
    const next = !isArchived
    setArchiveState({ key: archiveKey, isArchived: next })
    setIsPending(true)

    try {
      const response = next ? await archivePost(postIdOrSlug) : await unarchivePost(postIdOrSlug)
      setArchiveState({ key: archiveKey, isArchived: response.post.archived_at != null })
      refresh()
    } catch (err) {
      setArchiveState({ key: archiveKey, isArchived: !next })
      toastError(
        err,
        next
          ? t('extracted.actions.failedToArchivePostPleaseTry_6e860d12')
          : t('extracted.actions.failedToUnarchivePostPleaseTry_73fb9a98'),
      )
    } finally {
      setIsPending(false)
    }
  }

  const label = isArchived ? t('shared.postArchive.unarchive') : t('shared.postArchive.archive')
  const tooltip = isArchived
    ? t('shared.postArchive.unarchiveHint')
    : t('shared.postArchive.archiveHint')

  return (
    <TooltipProvider delayDuration={0}>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            type='button'
            variant='outline'
            size='touchSm'
            aria-pressed={isArchived}
            disabled={isPending}
            onClick={handleToggle}
            data-pw='post-archive-button'
          >
            {label}
          </Button>
        </TooltipTrigger>
        <TooltipContent>{tooltip}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  )
}
