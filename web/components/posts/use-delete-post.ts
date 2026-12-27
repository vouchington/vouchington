'use client'

import { useTranslations } from '@/lib/i18n/use-translations'
import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { deletePost } from '@/lib/api/client/post-mutations'
import onError, { onSuccess } from '@/lib/on-error'

export function useDeletePost(
  postIdOrSlug: string,
  onDeleted?: () => void,
  onRemoved?: () => void,
  expectedRemoved = false,
) {
  const t = useTranslations()
  const { push, refresh } = useRouter()
  const [isDeleting, setIsDeleting] = useState(false)

  const handleDelete = async () => {
    if (isDeleting) return
    setIsDeleting(true)
    try {
      const { outcome } = await (expectedRemoved
        ? deletePost(postIdOrSlug, true)
        : deletePost(postIdOrSlug))
      if (outcome === 'removed_from_community') {
        onSuccess(t('shared.postDeletion.removed'))
        setIsDeleting(false)
        onRemoved?.()
        refresh()
        return
      }
      onSuccess(t('extracted.actions.postDeleted_4352dab4'))
      onDeleted?.()
      push('/')
    } catch (err) {
      refresh()
      /* c8 ignore next 3 -- error path requires injecting a delete failure */
      onError(err, {
        fallback: t('extracted.actions.failedToDeletePostPleaseTry_f31b9834'),
        tags: { form: 'post-delete' },
      })
      setIsDeleting(false)
    }
  }

  return { isDeleting, handleDelete }
}
