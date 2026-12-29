'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { openModmailThread } from '@/lib/api/client/modmail'
import { modmailThreadHref } from '@/lib/links/entity-href'
import onError from '@/lib/on-error'
import { useDidHydrate } from '@/hooks/use-did-hydrate'
import { useTranslations } from '@/lib/i18n/use-translations'

interface Props {
  communitySlug: string
  onOpened?: (href: string) => void
}

export default function MessageModsButton({ communitySlug, onOpened }: Props) {
  const t = useTranslations()
  const didHydrate = useDidHydrate()
  const router = useRouter()
  const [loading, setLoading] = useState(false)

  async function handleMessageMods() {
    if (loading) return
    setLoading(true)
    try {
      const { thread } = await openModmailThread(communitySlug)
      const href = modmailThreadHref(communitySlug, thread)
      onOpened?.(href)
      router.push(href)
    } catch (err) {
      onError(err, {
        fallback: t(
          'extracted.communities.messageModsButton.failedToOpenMessageThreadWith_eeb857ec',
        ),
        tags: { action: 'message-mods', communitySlug },
      })
    } finally {
      setLoading(false)
    }
  }

  return (
    <Button
      size='touchSm'
      variant='outline'
      loading={loading}
      disabled={!didHydrate || loading}
      onClick={handleMessageMods}
      data-pw='message-mods-button'
    >
      {t('extracted.communities.messageModsButton.messageMods_9b926118')}
    </Button>
  )
}
