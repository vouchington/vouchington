'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { addCommunityListItemByType } from '@/lib/api/client'
import { ApiError } from '@vouchington/api-client'
import onError, { onSuccess } from '@/lib/on-error'
import { CommunityListAutocomplete } from './community-list-autocomplete'
import type { CommunityListItemType } from '@voucha/types/entities/community'
import { useTranslations } from '@/lib/i18n/use-translations'

interface AddCommunityListItemFormProps {
  communitySlug: string
  itemType: CommunityListItemType
}

export function AddCommunityListItemForm({
  communitySlug,
  itemType,
}: AddCommunityListItemFormProps) {
  const t = useTranslations()
  const { refresh } = useRouter()
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [isPending, startTransition] = useTransition()

  const isBusy = isSubmitting || isPending

  const handleSelect = async (entityId: string) => {
    if (isBusy) return
    setIsSubmitting(true)
    try {
      await addCommunityListItemByType(communitySlug, itemType, entityId)
      startTransition(() => refresh())
      onSuccess(t('shared.communityList.added'))
    } catch (err) {
      // Both duplicate additions and archival conflicts mean the open page is stale.
      if (err instanceof ApiError && err.status === 409) startTransition(() => refresh())
      const limit =
        err instanceof ApiError &&
        itemType === 'rss_feed' &&
        err.status === 422 &&
        err.code === 'community_list_feed_limit_reached' &&
        err.data &&
        typeof err.data === 'object' &&
        'limit' in err.data &&
        typeof err.data.limit === 'number'
          ? err.data.limit
          : undefined
      onError(err, {
        fallback: t('shared.communityList.addFailed'),
        displayMessageByCode:
          limit === undefined
            ? undefined
            : {
                community_list_feed_limit_reached: t(
                  'extracted.communities.addCommunityListItemForm.feedLimitReached_f93c20b1',
                  { limit },
                ),
              },
      })
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <div className='space-y-3 rounded-md border bg-card p-4'>
      <div>
        <h2 className='text-base font-semibold'>{t('shared.communityList.add')}</h2>
        <p className='text-sm text-muted-foreground'>
          {t('extracted.communities.addCommunityListItemForm.searchAndSelectAnItemTo_70e3aeeb')}
        </p>
      </div>
      <CommunityListAutocomplete
        itemType={itemType}
        onSelect={handleSelect}
        disabled={isBusy}
      />
    </div>
  )
}
