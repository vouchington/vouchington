'use client'

import { useAddOnce } from '@/hooks/use-add-once'
import { watchPressElsewhere } from '@/lib/focus/watch-press-elsewhere'
import { sharedSections as projectSharedSections } from '@/lib/household-list'
import { useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { InfiniteScroll } from '@/components/shared/infinite-scroll'
import { ListEnd } from '@/components/shared/list-end'
import { PaginatedListFooter } from '@/components/shared/paginated-list-footer'
import { HouseholdSectionController } from './household-section-controller'
import type { Household, HouseholdSection, HouseholdSectionListItem } from '@/types/my'
import { createHousehold, getHouseholdsClient } from '@/lib/api/client'
import { usePaginatedList } from '@/hooks/use-paginated-list'
import type { ListResponse, PageInfo } from '@/types/api-responses'
import { householdLimitDisplayMessages } from '@/lib/api/household-limit-messages'
import onError, { onSuccess } from '@/lib/on-error'
import { useTranslations } from '@/lib/i18n/use-translations'

interface Props {
  onHouseholdCreated?: (household: Household) => void
  initialOwnedSection: HouseholdSection | null
  initialSharedPage: ListResponse<HouseholdSectionListItem>
  ownedProbeSucceeded: boolean
  sharedLoadError: boolean
}

const PAGE_LIMIT = 25
const TERMINAL_PAGE_INFO: PageInfo = {
  has_next_page: false,
  start_cursor: null,
  end_cursor: null,
}

async function loadSharedSectionPage(
  after?: string,
): Promise<ListResponse<HouseholdSectionListItem>> {
  const householdPage = await getHouseholdsClient({ access: 'member', after, limit: PAGE_LIMIT })
  return projectSharedSections(householdPage)
}

export function HouseholdManager({
  onHouseholdCreated,
  initialOwnedSection,
  initialSharedPage,
  ownedProbeSucceeded,
  sharedLoadError: initialSharedLoadError,
}: Props) {
  const t = useTranslations()
  const createHouseholdOnce = useAddOnce(createHousehold)
  const [ownedSection, setOwnedSection] = useState(initialOwnedSection)
  const [sharedPage, setSharedPage] = useState(initialSharedPage)
  const [sharedLoadError, setSharedLoadError] = useState(initialSharedLoadError)
  const [retryingShared, setRetryingShared] = useState(false)
  const [accessByOwner, setAccessByOwner] = useState<Record<string, boolean | null>>({})
  const [creating, setCreating] = useState(false)
  // The household that replaced a pressed button and takes its focus, or 'none' when none was found.
  const [arrival, setArrival] = useState<string | null>(null)
  const createInFlight = useRef(false)
  const sharedRetryVersion = useRef(0)
  const pagination = usePaginatedList(
    sharedPage,
    '/api/v1/households',
    {
      access: 'member',
      limit: PAGE_LIMIT,
    },
    { loadPage: loadSharedSectionPage },
  )
  const sharedSections = pagination.pages.flatMap(page =>
    page.results.map(result => result.section),
  )

  async function handleCreate() {
    if (createInFlight.current || ownedSection || !ownedProbeSucceeded) return
    createInFlight.current = true
    setCreating(true)
    const pressedElsewhere = watchPressElsewhere()
    try {
      const { household } = await createHouseholdOnce({})
      setOwnedSection({
        household,
        isOwner: true,
        memberships: [],
        membershipPageInfo: TERMINAL_PAGE_INFO,
        membershipLoadError: false,
      })
      if (!pressedElsewhere()) setArrival(household.id)
      onHouseholdCreated?.(household)
      onSuccess(t('extracted.actions.householdCreated_a6f94d37'))
    } catch (err) {
      onError(err, {
        fallback: t('extracted.actions.failedToCreateHousehold_3280dee9'),
        displayMessageByCode: householdLimitDisplayMessages(t, 'create'),
      })
    } finally {
      pressedElsewhere()
      createInFlight.current = false
      setCreating(false)
    }
  }

  async function retrySharedFirstPage() {
    const requestVersion = ++sharedRetryVersion.current
    setRetryingShared(true)
    const pressedElsewhere = watchPressElsewhere()
    try {
      const page = await loadSharedSectionPage()
      if (sharedRetryVersion.current !== requestVersion) return
      setSharedPage(page)
      setSharedLoadError(false)
      if (!pressedElsewhere()) setArrival(page.results[0]?.section.household.id ?? 'none')
    } catch (err) {
      if (sharedRetryVersion.current !== requestVersion) return
      onError(err, { fallback: t('extracted.actions.failedToLoadSharedHouseholds_73b62b1b') })
    } finally {
      pressedElsewhere()
      if (sharedRetryVersion.current === requestVersion) setRetryingShared(false)
    }
  }

  const sections = ownedSection ? [ownedSection, ...sharedSections] : sharedSections
  const handleLoadMoreShared = pagination.loadMore
  return (
    <div
      className='space-y-6'
      data-pw='household-manager'
    >
      {!ownedSection && ownedProbeSucceeded && (
        <section
          className='space-y-3'
          data-pw='household-create-section'
        >
          <p className='text-sm text-muted-foreground'>{t('shared.household.none')}</p>
          <Button
            onClick={() => {
              void handleCreate()
            }}
            loading={creating}
            disabled={creating}
            data-pw='household-create'
          >
            {creating
              ? t('extracted.communities.createCommunityForm.creating_def70944')
              : t('shared.household.create')}
          </Button>
        </section>
      )}
      {sections.map((section, index) => (
        <HouseholdSectionController
          key={section.household.id}
          initialSection={section}
          isArrival={arrival === section.household.id}
          financialAccess={
            section.isOwner ? undefined : accessByOwner[section.household.owner_user_id]
          }
          onFinancialAccessChange={granted =>
            setAccessByOwner(current => ({
              ...current,
              [section.household.owner_user_id]: granted,
            }))
          }
          sharedCount={sharedSections.length}
          sharedIndex={sections.slice(0, index + 1).filter(item => !item.isOwner).length}
        />
      ))}
      {sharedLoadError ? (
        <PaginatedListFooter
          mode='retry-only'
          fetchError={new Error(t('extracted.actions.failedToLoadSharedHouseholds_73b62b1b'))}
          canLoadMore
          loadingMore={retryingShared}
          clearError={() => undefined}
          loadMore={retrySharedFirstPage}
        />
      ) : (
        <InfiniteScroll
          itemCount={sharedSections.length}
          hasNextPage={pagination.hasNextPage}
          endCursor={pagination.endCursor}
          onLoadMore={handleLoadMoreShared}
          loadingMore={pagination.loadingMore}
          fetchError={pagination.fetchError}
          clearError={pagination.clearError}
          resetKey={pagination.resetKey}
        >
          {null}
        </InfiniteScroll>
      )}
      {arrival === 'none' && <ListEnd />}
    </div>
  )
}
