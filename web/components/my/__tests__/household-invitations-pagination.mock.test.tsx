import { toast } from 'sonner'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { navMockModule } from '@/test-helpers/next-navigation-mock'
import { HouseholdInvitations } from '../household-invitations'
import * as api from '@/lib/api/client/household-invitations'
import {
  makeHouseholdInvitation,
  makeHouseholdInvitationList,
  makeHouseholdInvitationPage,
} from '@/test-helpers/api-responses/household-invitations'

vi.mock(import('next/navigation'), () => navMockModule)

vi.mock(import('@/components/users/user-autocomplete'), () => ({
  UserAutocomplete: ({ onChange }) => (
    <button
      type='button'
      onClick={() => onChange('user-alex', 'alex')}
    >
      Select alex
    </button>
  ),
}))

describe('HouseholdInvitations pagination', () => {
  afterEach(() => vi.restoreAllMocks())

  it('shows the pending invitation for revocation even when the sent list failed', async () => {
    vi.spyOn(toast, 'error').mockReturnValue('toast')
    vi.spyOn(toast, 'success').mockReturnValue('toast')
    const invitation = makeHouseholdInvitation({ relationship: 'Family' })
    vi.spyOn(api, 'createHouseholdInvitation').mockResolvedValueOnce({ invitation })
    vi.spyOn(api, 'revokeHouseholdInvitation').mockResolvedValueOnce(undefined)
    render(
      <HouseholdInvitations
        kind='sent'
        householdId={invitation.household_id}
        initialPage={{ ...makeHouseholdInvitationPage([]), loadError: true }}
      />,
    )
    expect(screen.queryByText('No pending invitations.')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Select alex' }))
    const relationship = screen.getByLabelText('Relationship (optional)')
    fireEvent.change(relationship, { target: { value: 'Sibling' } })
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Send invitation' })))
    expect(screen.getByRole('button', { name: 'Retry' })).toBeEnabled()
    expect(screen.getByRole('listitem')).toHaveTextContent('Family')
    await act(async () =>
      fireEvent.click(screen.getByRole('button', { name: 'Revoke invitation' })),
    )
    expect(api.revokeHouseholdInvitation).toHaveBeenCalledExactlyOnceWith(
      invitation.household_id,
      invitation.id,
    )
    expect(relationship).toHaveValue('Sibling')
    expect(screen.queryByRole('listitem')).toBeNull()
    expect(screen.getByRole('alert')).toBeVisible()
  })

  it('offers manual continuation without an empty message until the final page', async () => {
    const initial = makeHouseholdInvitationPage([])
    initial.pageInfo = { has_next_page: true, start_cursor: null, end_cursor: 'next' }
    vi.spyOn(api, 'getMyHouseholdInvitationsClient').mockResolvedValueOnce(
      makeHouseholdInvitationList([]),
    )
    render(
      <HouseholdInvitations
        kind='received'
        initialPage={initial}
      />,
    )

    expect(screen.queryByText('No pending invitations.')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Load more invitations' }))

    expect(await screen.findByText('No pending invitations.')).toBeVisible()
    expect(api.getMyHouseholdInvitationsClient).toHaveBeenCalledExactlyOnceWith({
      after: 'next',
      limit: 25,
    })
    expect(screen.queryByRole('button', { name: 'Load more invitations' })).not.toBeInTheDocument()
  })
})
