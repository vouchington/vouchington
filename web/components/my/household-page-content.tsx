'use client'

import { useState } from 'react'
import { HouseholdManager } from './household-manager'
import { HouseholdInvitations } from './household-invitations'
import type { Household, HouseholdSection, HouseholdSectionListItem } from '@/types/my'
import type { HouseholdInvitationPage } from '@/types/household-invitations'
import type { ListResponse } from '@/types/api-responses'

interface Props {
  initialOwnedSection: HouseholdSection | null
  initialSharedPage: ListResponse<HouseholdSectionListItem>
  ownedProbeSucceeded: boolean
  sharedLoadError: boolean
  sentInvitations: HouseholdInvitationPage | null
  receivedInvitations: HouseholdInvitationPage
}

const EMPTY_INVITATIONS: HouseholdInvitationPage = {
  invitations: [],
  pageInfo: { has_next_page: false, start_cursor: null, end_cursor: null },
  loadError: false,
}

export function HouseholdPageContent(props: Props) {
  const [createdHousehold, setCreatedHousehold] = useState<Household | null>(null)
  const household = createdHousehold ?? props.initialOwnedSection?.household
  // The manager owns cursor history. A server refresh after acceptance supplies a new first page.
  const [version, setVersion] = useState({ source: props.initialSharedPage, value: 0 })
  let managerKey = version.value
  if (version.source !== props.initialSharedPage) {
    managerKey++
    setVersion({ source: props.initialSharedPage, value: managerKey })
  }
  return (
    <>
      <HouseholdManager
        key={managerKey}
        initialOwnedSection={props.initialOwnedSection}
        initialSharedPage={props.initialSharedPage}
        ownedProbeSucceeded={props.ownedProbeSucceeded}
        sharedLoadError={props.sharedLoadError}
        onHouseholdCreated={setCreatedHousehold}
      />
      {household && (
        <HouseholdInvitations
          key={household.id}
          kind='sent'
          householdId={household.id}
          ownerId={household.owner_user_id}
          initialPage={props.sentInvitations ?? EMPTY_INVITATIONS}
        />
      )}
      <HouseholdInvitations
        kind='received'
        initialPage={props.receivedInvitations}
      />
    </>
  )
}
