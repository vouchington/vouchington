'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { deleteShare } from '@/lib/api/client/post-follower-distributions'
import { useTranslations } from '@/lib/i18n/use-translations'
import onError, { onSuccess } from '@/lib/on-error'

export function DeleteShareButton({ id }: { id: string }) {
  const t = useTranslations()
  const router = useRouter()
  const [pending, setPending] = useState(false)
  async function remove() {
    setPending(true)
    try {
      await deleteShare(id)
      onSuccess(t('shared.promptHistory.deleted'))
      router.refresh()
    } catch (err) {
      onError(err, { fallback: t('extracted.api.errorHelpers.somethingWentWrong_ab827e3f') })
      setPending(false)
    }
  }
  return (
    <Button
      variant='ghost'
      size='sm'
      disabled={pending}
      onClick={remove}
    >
      {t('shared.deleteShare')}
    </Button>
  )
}
