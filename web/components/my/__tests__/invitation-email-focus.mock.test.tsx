import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi, type Mock } from 'vitest'
import { useFreshAuthenticationMock } from '@/test-helpers/components/my/mfa-reauth-dialog.mock-support'
import { deferred } from '@/test-helpers/components/my/household-manager'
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

/** Holds a request until `finish` answers it, so that the page shows the request in progress. */
function holdRequest(request: Mock) {
  const { promise, resolve } = deferred<unknown>()
  request.mockReturnValueOnce(promise)
  return async (value?: unknown) => {
    await waitFor(() => expect(screen.getAllByRole('button', { name: 'Remove' })[0]).toBeDisabled())
    resolve(value)
  }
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
    // The row takes the focus while the page still refreshes, and its buttons are disabled until then.
    await waitFor(() => expect(screen.getByRole('button', { name: 'Decline' })).toBeEnabled())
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

  it('returns to the invitation, not its Accept button, when a clicked Decline fails', async () => {
    vi.mocked(declineHouseholdInvitation).mockRejectedValue(new Error('offline'))
    render(
      <HouseholdInvitations
        kind='received'
        initialPage={makeHouseholdInvitationPage([makeHouseholdInvitation()])}
      />,
    )
    press('Decline')
    await waitFor(() => expect(screen.getByRole('listitem')).toHaveFocus())
  })
})

describe('keyboard focus on email addresses', () => {
  beforeEach(() => {
    vi.mocked(requestMyEmailAddressVerification).mockResolvedValue({
      email_address: 'tests+focus-new@voucha.ai',
    })
  })

  it('follows the steps of adding an address', async () => {
    render(<EmailManager initialData={emailList('tests+focus-a@voucha.ai')} />)
    expect(document.body).toHaveFocus()
    press('Add email address')
    const input = screen.getByLabelText('New email address')
    expect(input).toHaveFocus()
    press('Cancel')
    expect(screen.getByRole('button', { name: 'Add email address' })).toHaveFocus()
    press('Add email address')
    fireEvent.change(screen.getByLabelText('New email address'), {
      target: { value: 'tests+focus-new@voucha.ai' },
    })
    press('Send verification code')
    await waitFor(() => expect(screen.getByLabelText('Verification code')).toHaveFocus())
  })

  it('moves to the next address after one is removed, or else to the one before it', async () => {
    render(
      <EmailManager
        initialData={emailList(
          'tests+focus-a@voucha.ai',
          'tests+focus-b@voucha.ai',
          'tests+focus-c@voucha.ai',
        )}
      />,
    )
    const finishFirst = holdRequest(vi.mocked(deleteMyEmailAddress))
    press('Remove')
    await finishFirst()
    await waitFor(() => expect(rowOf('tests+focus-c@voucha.ai')).toHaveFocus())
    const finishSecond = holdRequest(vi.mocked(deleteMyEmailAddress))
    press('Remove')
    await finishSecond()
    await waitFor(() => expect(rowOf('tests+focus-a@voucha.ai')).toHaveFocus())
  })

  it('returns to the address and disables the open form while a removal fails', async () => {
    const { promise, reject } = deferred<unknown>()
    vi.mocked(deleteMyEmailAddress).mockReturnValueOnce(promise as never)
    render(
      <EmailManager
        initialData={emailList('tests+focus-a@voucha.ai', 'tests+focus-b@voucha.ai')}
      />,
    )
    press('Add email address')
    press('Remove')
    await waitFor(() => expect(screen.getByRole('button', { name: /^Sending/ })).toBeDisabled())
    screen.getByRole('button', { name: 'Remove' }).blur()
    reject(new Error('offline'))
    await waitFor(() => expect(rowOf('tests+focus-b@voucha.ai')).toHaveFocus())
  })

  it('stays on an address that became the primary one', async () => {
    const finish = holdRequest(vi.mocked(setPrimaryMyEmailAddress))
    render(
      <EmailManager
        initialData={emailList('tests+focus-a@voucha.ai', 'tests+focus-b@voucha.ai')}
      />,
    )
    press('Set primary')
    await finish(emailList('tests+focus-b@voucha.ai', 'tests+focus-a@voucha.ai'))
    await waitFor(() => expect(rowOf('tests+focus-b@voucha.ai')).toHaveFocus())
  })
})
