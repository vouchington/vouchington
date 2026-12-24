import { redirect } from 'next/navigation'
import { Suspense } from 'react'

import { ErrorBoundary } from '@/components/ui/error-boundary'
import { getCurrentUser } from '@/lib/auth/get-current-user'
import { requestLoginHref } from '@/lib/auth/request-login-href'
import { getEntityRelations } from '@/lib/api/server'
import { getPublisherTypes } from '@/lib/api/server/topics'
import { getTranslations } from '@/lib/i18n/get-translations'
import { ManageTagsContent } from './manage-tags-content'
import { ManageTagsCard } from './manage-tags-card'
import type { TagRelationTab } from './tag-relation-configs'

const tagsErrorFallback = <div className='text-sm text-destructive'>Error loading tags</div>
const tagsLoadingFallback = <div className='text-sm text-muted-foreground'>Loading...</div>

interface ManageTagsTabsProps {
  entityType: string
  entityId: string
  tabs: readonly TagRelationTab[]
  activeTab: string
  showVoting?: boolean
}

export async function ManageTagsTabs({
  entityType,
  entityId,
  tabs,
  activeTab,
  showVoting,
}: ManageTagsTabsProps) {
  const currentUser = await getCurrentUser()
  if (!currentUser) {
    redirect(await requestLoginHref())
  }

  const activeTabConfig = tabs.find(tab => tab.value === activeTab) ?? tabs[0]!
  const relationsPromise = getEntityRelations(
    entityType,
    entityId,
    activeTabConfig.predicate,
    activeTabConfig.objectType,
    { searchParams: { sort: 'best' } },
  )

  const [t, publisherTypes] = await Promise.all([
    getTranslations(),
    activeTabConfig.predicate === 'publisher_type' ? getPublisherTypes() : undefined,
  ])
  const enumOptions = publisherTypes?.publisher_types

  return (
    <div className='space-y-4'>
      <ManageTagsCard heading={t(activeTabConfig.label)}>
        <ErrorBoundary fallback={tagsErrorFallback}>
          <Suspense fallback={tagsLoadingFallback}>
            <ManageTagsContent
              entityType={entityType}
              entityId={entityId}
              predicate={activeTabConfig.predicate}
              objectType={activeTabConfig.objectType}
              label={t(activeTabConfig.label)}
              relationsPromise={relationsPromise}
              enumOptions={enumOptions}
              isAuthenticated
              showVoting={showVoting}
            />
          </Suspense>
        </ErrorBoundary>
      </ManageTagsCard>
    </div>
  )
}
