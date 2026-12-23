'use client'

import { ListContinuation } from '@/components/shared/list-continuation'
import { Button } from '@/components/ui/button'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useTranslations } from '@/lib/i18n/use-translations'
import { CommunityRaidModeActiveList } from './community-raid-mode-active-list'
import type { useCommunityRestrictionPages } from './use-community-restriction-pages'

interface Props {
  pages: ReturnType<typeof useCommunityRestrictionPages>
  liftingId: string | null
  isBusy: boolean
  onLift: (id: string) => void
}

export function CommunityRaidModeRestrictions({ pages, liftingId, isBusy, onLift }: Props) {
  const t = useTranslations()
  return (
    <Tabs
      value={pages.status}
      onValueChange={async status => pages.load(status === 'past' ? 'past' : 'active')}
      // Each tab sends a request, so arrow keys only move the focus.
      activationMode='manual'
    >
      <TabsList aria-label={t('moderation.restrictions.status')}>
        <TabsTrigger value='active'>{t('moderation.restrictions.active')}</TabsTrigger>
        <TabsTrigger value='past'>{t('moderation.restrictions.past')}</TabsTrigger>
      </TabsList>
      {(['active', 'past'] as const).map(status => (
        <TabsContent
          key={status}
          value={status}
          // The old list stays until the new one arrives.
          aria-busy={pages.isReplacingList}
          className='space-y-3 aria-busy:opacity-60'
        >
          <CommunityRaidModeActiveList
            restrictions={pages.restrictions}
            status={status}
            liftingId={liftingId}
            isBusy={isBusy}
            onLift={onLift}
          />
          <ListContinuation
            isShown={Boolean(
              pages.visibleData.page_info.has_next_page && pages.visibleData.page_info.end_cursor,
            )}
          >
            <Button
              variant='outline'
              loading={pages.isLoading}
              onClick={async () => pages.load(status, pages.visibleData.page_info.end_cursor!)}
            >
              {t('moderation.restrictions.loadMore')}
            </Button>
          </ListContinuation>
        </TabsContent>
      ))}
    </Tabs>
  )
}
