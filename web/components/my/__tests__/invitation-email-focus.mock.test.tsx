import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useFreshAuthenticationMock } from '@/test-helpers/components/my/mfa-reauth-dialog.mock-support'
import { createNavMock, navMockModule } from '@/test-helpers/next-navigation-mock'
import {
  makeHouseholdInvitation,
  makeHouseholdInvitationPage,
} from '@/test-helpers/api-responses/household-invitations'
import type { EmailAddress } from '@/types/user'

vi.mock(import('next/navigation'), () => navMockModule)
vi.mock(import('@/components/my/use-fresh-authentication'), () => ({
  useFreshAuthentication: useFreshAuthenticationMock,
}))
vi.mock(import('@/components/users/user-autocomplete'), () => ({ UserAutocomplete: () => <div /> }))
vi.mock(import('@/lib/on-error'), () => ({
  default: vi.fn<typeof import('@/lib/on-error').default>(),
  onSuccess: vi.fn<typeof import('@/lib/on-error').onSuccess>(),
}))
vi.mock(
  import('sonner'),
  () =>
    ({
      toast: { info: vi.fn<VitestLooseMock>() },
    }) as unknown as typeof import('sonner'),
)
vi.mock(import('@/lib/api/client/household-invitations'), () => ({
  acceptHouseholdInvitation: vi.fn<VitestLooseMock>(),
  declineHouseholdInvitation: vi.fn<VitestLooseMock>(),
  createHouseholdInvitation: vi.fn<VitestLooseMock>(),
  revokeHouseholdInvitation: vi.fn<VitestLooseMock>(),
  getHouseholdInvitationsClient: vi.fn<VitestLooseMock>(),
  getMyHouseholdInvitationsClient: vi.fn<VitestLooseMock>(),
}))
vi.mock(import('@/lib/api/client'), () => ({
  deleteMyEmailAddress: vi.fn<VitestLooseMock>(),
  getMyEmailAddressesClient: vi.fn<VitestLooseMock>(),
  requestMyEmailAddressVerification: vi.fn<VitestLooseMock>(),
  setPrimaryMyEmailAddress: vi.fn<VitestLooseMock>(),
  verifyMyEmailAddress: vi.fn<VitestLooseMock>(),
}))

import {
  deleteMyEmailAddress,
  requestMyEmailAddressVerification,
  setPrimaryMyEmailAddress,
} from '@/lib/api/client'
import { declineHouseholdInvitation } from '@/lib/api/client/household-invitations'
import { BusyButtonFocus } from '@/lib/focus/busy-button-focus'
import { EmailManager } from '../email-manager'
import { HouseholdInvitations } from '../household-invitations'

const onePage = { has_next_page: false, end_cursor: null, start_cursor: null }

/** Answers after a moment, as a server does, so that the page shows the request in progress. */
function answer(value: unknown) {
  return () =>
    new Promise(resolve => {
      setTimeout(resolve, 0, value)
    }) as never
}

function emailList(primary: string, ...others: string[]) {
  return {
    results: [primary, ...others].map(address => ({
      email_address: address,
      is_primary: address === primary,
    })) as EmailAddress[],
    page_info: onePage,
  }
}

/** Presses a button the way a keyboard does. jsdom keeps the focus on a button that is disabled. */
function press(name: string, index = 0) {
  const button = screen.getAllByRole('button', { name })[index]!
  button.focus()
  fireEvent.keyDown(button, { key: 'Enter' })
  fireEvent.click(button)
  if (button.matches(':disabled')) button.blur()
}

function rowOf(text: string) {
  return screen.getByText(text).closest('li')
}

describe('keyboard focus on household invitations', () => {
  const nav = createNavMock()

  beforeEach(() => {
    nav.reset()
    vi.mocked(declineHouseholdInvitation).mockResolvedValue(undefined as never)
  })

  it('moves to the next invitation, not its Accept button, and then to the empty message', async () => {
    const ids = ['00000000-0000-7000-8000-000000000302', '00000000-0000-7000-8000-000000000301']
    render(
      <HouseholdInvitations
        kind='received'
        initialPage={makeHouseholdInvitationPage(ids.map(id => makeHouseholdInvitation({ id })))}
      />,
    )
    press('Decline')
    await waitFor(() => expect(screen.getByRole('listitem')).toHaveFocus())
    press('Decline')
    await waitFor(() => expect(screen.getByText('No pending invitations.')).toHaveFocus())
  })

  it('returns to the pressed button when the answer could not be sent', async () => {
    vi.mocked(declineHouseholdInvitation).mockRejectedValue(new Error('offline'))
    render(
      <>
        <BusyButtonFocus />
        <HouseholdInvitations
          kind='received'
          initialPage={makeHouseholdInvitationPage([makeHouseholdInvitation()])}
        />
      </>,
    )
    press('Decline')
    expect(document.body).toHaveFocus()
    await waitFor(() => expect(screen.getByRole('button', { name: 'Decline' })).toHaveFocus())
  })
})

describe('keyboard focus on email addresses', () => {
  beforeEach(() => {
    vi.mocked(deleteMyEmailAddress).mockImplementation(answer(undefined))
    vi.mocked(requestMyEmailAddressVerification).mockResolvedValue({
      email_address: 'new@example.com',
    })
  })

  it('follows the steps of adding an address', async () => {
    render(<EmailManager initialData={emailList('a@example.com')} />)
    expect(document.body).toHaveFocus()
    press('Add email address')
    const input = screen.getByLabelText('New email address')
    expect(input).toHaveFocus()
    press('Cancel')
    expect(screen.getByRole('button', { name: 'Add email address' })).toHaveFocus()
    press('Add email address')
    fireEvent.change(screen.getByLabelText('New email address'), {
      target: { value: 'new@example.com' },
    })
    press('Send verification code')
    await waitFor(() => expect(screen.getByLabelText('Verification code')).toHaveFocus())
  })

  it('moves to the next address after one is removed, and then to the add button', async () => {
    render(
      <EmailManager initialData={emailList('a@example.com', 'b@example.com', 'c@example.com')} />,
    )
    press('Remove')
    await waitFor(() => expect(rowOf('c@example.com')).toHaveFocus())
    press('Remove')
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Add email address' })).toHaveFocus(),
    )
  })

  it('stays on an address that became the primary one', async () => {
    vi.mocked(setPrimaryMyEmailAddress).mockImplementation(
      answer(emailList('b@example.com', 'a@example.com')),
    )
    render(<EmailManager initialData={emailList('a@example.com', 'b@example.com')} />)
    press('Set primary')
    await waitFor(() => expect(rowOf('b@example.com')).toHaveFocus())
  })
})
