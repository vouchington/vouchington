import { act, fireEvent, render, screen } from '@testing-library/react'
import { ApiError } from '@vouchington/api-client'
import { frMessages } from '@ts-shared/test-helpers/locale-catalogs.mts'
import { UiLocaleProvider } from '@/lib/i18n/ui-locale-provider'
import { mergeMessages } from '@/lib/i18n/use-translations'
import * as picker from '@/components/users/user-autocomplete'
import { toast } from 'sonner'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createNavMock, navMockModule } from '@/test-helpers/next-navigation-mock'
import { HouseholdInvitations } from '../household-invitations'
import * as api from '@/lib/api/client/household-invitations'
import {
  makeHouseholdInvitation,
  makeHouseholdInvitationPage,
} from '@/test-helpers/api-responses/household-invitations'

vi.mock(import('next/navigation'), () => navMockModule)

describe('HouseholdInvitations errors', () => {
  const nav = createNavMock()
  afterEach(() => {
    vi.restoreAllMocks()
    nav.reset()
  })

  it('shows the French self-invitation refusal and keeps the relationship draft', async () => {
    mergeMessages('fr', frMessages)
    const toastError = vi.spyOn(toast, 'error').mockReturnValue('toast')
    const { household_id, household_owner } = makeHouseholdInvitation()
    // The real picker excludes the owner. Exercise the server refusal independently.
    vi.spyOn(picker, 'UserAutocomplete').mockImplementation(({ onChange }) => (
      <button
        type='button'
        onClick={() => onChange(household_owner.id, 'owner')}
      >
        @owner
      </button>
    ))
    vi.spyOn(api, 'createHouseholdInvitation').mockRejectedValueOnce(
      new ApiError('You cannot invite yourself', 422, { code: 'HOUSEHOLD_INVITATION_SELF' }),
    )
    render(
      <UiLocaleProvider uiLocale='fr'>
        <HouseholdInvitations
          kind='sent'
          householdId={household_id}
          initialPage={makeHouseholdInvitationPage([])}
        />
      </UiLocaleProvider>,
    )

    fireEvent.click(screen.getByRole('button', { name: '@owner' }))
    const relationship = screen.getByLabelText('Lien (facultatif)')
    fireEvent.change(relationship, { target: { value: 'Famille' } })
    await act(async () =>
      fireEvent.click(screen.getByRole('button', { name: 'Envoyer une invitation' })),
    )

    expect(toastError).toHaveBeenCalledExactlyOnceWith('Vous ne pouvez pas vous inviter vous-même.')
    expect(relationship).toHaveValue('Famille')
  })

  it('drops an invitation that was answered or revoked elsewhere and reloads the page data', async () => {
    const toastError = vi.spyOn(toast, 'error').mockReturnValue('toast')
    vi.spyOn(api, 'acceptHouseholdInvitation').mockRejectedValueOnce(
      new ApiError('Invitation is no longer pending', 409, {
        code: 'HOUSEHOLD_INVITATION_NOT_PENDING',
      }),
    )
    render(
      <HouseholdInvitations
        kind='received'
        initialPage={makeHouseholdInvitationPage([makeHouseholdInvitation()])}
      />,
    )

    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Accept' })))

    expect(screen.getByText('No pending invitations.')).toBeInTheDocument()
    expect(toastError).toHaveBeenCalledExactlyOnceWith(
      'This invitation was already answered or revoked.',
    )
    expect(nav.refresh).toHaveBeenCalledOnce()
  })
})
