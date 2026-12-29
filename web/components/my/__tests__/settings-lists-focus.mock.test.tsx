import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  MfaReauthDialogMock,
  mfaReauthOnErrorModule,
  mfaReauthStatus as mfaStatus,
} from '@/test-helpers/components/my/mfa-reauth-dialog.mock-support'

vi.mock(import('next/navigation'), () => ({
  useRouter: vi.fn<VitestLooseMock>(() => ({ push: vi.fn<VitestLooseMock>() })),
}))

vi.mock(import('@/lib/api/client'), () => ({
  createMyProfileLink: vi.fn<VitestLooseMock>(),
  deleteMyProfileLink: vi.fn<VitestLooseMock>(),
  reorderMyProfileLinks: vi.fn<VitestLooseMock>(),
  updateMyProfileLink: vi.fn<VitestLooseMock>(),
}))

vi.mock(import('@/lib/api/client/referral-links'), () => ({
  updateReferralLink: vi.fn<VitestLooseMock>(),
  deleteReferralLink: vi.fn<VitestLooseMock>(),
  activateReferralLink: vi.fn<VitestLooseMock>(),
  deactivateReferralLink: vi.fn<VitestLooseMock>(),
  unfurlReferralLink: vi.fn<VitestLooseMock>(),
  getMyReferralLinksClient: vi.fn<VitestLooseMock>(),
}))

vi.mock(import('@/components/posts/topic-autocomplete'), () => ({
  TopicAutocomplete: () => <div />,
}))

vi.mock(
  import('@/components/my/mfa-reauth-dialog'),
  () =>
    ({
      MfaReauthDialog: MfaReauthDialogMock,
    }) as unknown as typeof import('@/components/my/mfa-reauth-dialog'),
)

vi.mock(import('@/lib/on-error'), () => mfaReauthOnErrorModule())

import { deleteMyProfileLink, reorderMyProfileLinks } from '@/lib/api/client'
import { ApiError } from '@vouchington/api-client'
import onError from '@/lib/on-error'
import { updateReferralLink, deactivateReferralLink } from '@/lib/api/client/referral-links'
import type { UserReferralLinkWithDetails } from '@/types/api-responses'
import type { Passkey, ProfileLink, TotpAuthenticator } from '@/types/user'
import { PasskeyManager } from '../passkey-manager'
import { ProfileLinks } from '../profile-links'
import { ReferralLinksManager } from '../referral-links-manager'
import { TotpManager } from '../totp-manager'

const onePage = { has_next_page: false, end_cursor: null, start_cursor: null }

/** Presses a button the way a keyboard does. jsdom keeps the focus on a button that is disabled. */
function press(name: string | RegExp, index = 0) {
  const button = screen.getAllByRole('button', { name })[index]!
  button.focus()
  fireEvent.click(button)
  if (button.matches(':disabled')) button.blur()
}

function renderProfileLinks() {
  const links = ['a', 'b', 'c'].map(name => ({
    id: name,
    link_type: 'url',
    url: `https://${name}.example.com`,
    handle: null,
    name,
    sort_order: 0,
  }))
  render(<ProfileLinks initialLinks={links as ProfileLink[]} />)
}

describe('keyboard focus on profile links', () => {
  beforeEach(() => {
    vi.mocked(deleteMyProfileLink).mockResolvedValue(undefined as never)
    vi.mocked(reorderMyProfileLinks).mockResolvedValue(undefined as never)
  })

  it('moves to the form and back', () => {
    renderProfileLinks()
    press('Edit b link')
    expect(screen.getByLabelText('URL')).toHaveFocus()
    press('Cancel')
    expect(screen.getByRole('button', { name: 'Edit b link' })).toHaveFocus()
    press('Add link')
    press('Cancel')
    expect(screen.getByRole('button', { name: 'Add link' })).toHaveFocus()
  })

  it('stays on the move button while a link moves, and changes direction at the end', async () => {
    renderProfileLinks()
    press('Move down', 0)
    await waitFor(() =>
      expect(screen.getAllByRole('button', { name: 'Move down' })[1]).toHaveFocus(),
    )
    press('Move down', 1)
    await waitFor(() => expect(screen.getAllByRole('button', { name: 'Move up' })[2]).toHaveFocus())
  })

  it('moves to the next link after one is deleted', async () => {
    renderProfileLinks()
    press('Delete b link')
    await waitFor(() => expect(screen.getByRole('button', { name: 'Edit c link' })).toHaveFocus())
    expect(screen.queryByText('https://b.example.com')).not.toBeInTheDocument()
  })
})

describe('keyboard focus on sign-in methods', () => {
  const row = { id: 'one', name: 'One', created_at: '2026-01-01T00:00:00Z' }

  it.each([
    [
      'passkey',
      () => (
        <PasskeyManager
          initialData={{ results: [row as Passkey], page_info: onePage }}
          mfaStatus={mfaStatus}
        />
      ),
    ],
    [
      'authenticator',
      () => (
        <TotpManager
          initialData={{ results: [row as TotpAuthenticator], page_info: onePage }}
          mfaStatus={mfaStatus}
        />
      ),
    ],
  ])('follows renaming, removing and adding a %s', (_kind, manager) => {
    render(manager())
    press('Rename')
    expect(screen.getByRole('textbox')).toHaveFocus()
    press('Cancel')
    expect(screen.getByRole('button', { name: 'Rename' })).toHaveFocus()
    press('Remove')
    expect(screen.getByRole('button', { name: 'Confirm' })).toHaveFocus()
    press('Cancel')
    expect(screen.getByRole('button', { name: 'Rename' })).toHaveFocus()
    press(/^Add/)
    expect(screen.getByRole('textbox')).toHaveFocus()
  })
})

describe('keyboard focus on referral links', () => {
  const link: UserReferralLinkWithDetails = {
    user_id: 'user',
    url_id: 'url-one',
    created_at: '2024-01-01T00:00:00Z',
    updated_at: '2024-01-01T00:00:00Z',
    unfurl_completed_at: null,
    unfurl_failed_at: null,
    unfurl_last_error: null,
    id: 'one',
    url: 'https://bank.example.com/ref',
    label: 'Mine',
    referral_program_id: 'program',
    referral_program_name: 'Bank',
    referral_program_slug: 'bank',
    parent_link_id: null,
    activated_at: null,
    deactivated_at: null,
    unfurl_requested_at: null,
  }

  it.each(['fails', 'succeeds'])(
    'keeps the newer label draft when the first save %s',
    async outcome => {
      const save = Promise.withResolvers<void>()
      vi.mocked(updateReferralLink).mockReturnValueOnce(save.promise)
      const second = {
        ...link,
        id: 'two',
        url_id: 'url-two',
        url: 'https://bank.example.com/other',
        label: 'Other',
      }
      render(
        <ReferralLinksManager
          initialLinks={[link, second]}
          initialPageInfo={null}
          hasPlusTier={false}
        />,
      )
      press('Edit label')
      fireEvent.change(screen.getByRole('textbox'), { target: { value: ' First draft ' } })
      press('Save')
      expect(updateReferralLink).toHaveBeenCalledWith(link.id, { label: 'First draft' })
      expect(screen.getByRole('textbox')).toBeDisabled()
      expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled()
      press('Edit label', 1)
      fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Second draft' } })
      await act(async () => {
        if (outcome === 'fails') save.reject(new Error('Network error'))
        else save.resolve()
      })
      expect(screen.getByRole('textbox')).toHaveValue('Second draft')
      press('Edit label')
      expect(screen.getByRole('textbox')).toHaveValue(
        outcome === 'fails' ? ' First draft ' : 'First draft',
      )
      press('Edit label', 1)
      expect(screen.getByRole('textbox')).toHaveValue('Second draft')
    },
  )

  it.each(['label', 'activation'])('keeps both edits when %s completes last', async last => {
    const active = { ...link, activated_at: link.created_at }
    const save = Promise.withResolvers<void>()
    const deactivate = Promise.withResolvers<Awaited<ReturnType<typeof deactivateReferralLink>>>()
    vi.mocked(updateReferralLink).mockReturnValueOnce(save.promise)
    vi.mocked(deactivateReferralLink).mockReturnValueOnce(deactivate.promise)
    render(
      <ReferralLinksManager
        initialLinks={[active]}
        initialPageInfo={null}
        hasPlusTier={false}
      />,
    )
    press('Edit label')
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Revised' } })
    press('Save')
    press('Deactivate')
    expect(updateReferralLink).toHaveBeenCalledWith(link.id, { label: 'Revised' })
    expect(deactivateReferralLink).toHaveBeenCalledWith(link.id)
    const finishToggle = () =>
      deactivate.resolve({
        referral_link: {
          id: link.id,
          activated_at: active.activated_at,
          deactivated_at: '2025-01-01T00:00:00Z',
        },
      })
    const finishSave = () => save.resolve()
    await act(async () => {
      ;(last === 'label' ? finishToggle : finishSave)()
    })
    await act(async () => {
      ;(last === 'label' ? finishSave : finishToggle)()
    })
    expect(screen.getByText('Revised')).toBeVisible()
    expect(screen.getByText('Inactive')).toBeVisible()
    expect(screen.getByRole('button', { name: 'Activate' })).toBeEnabled()
  })

  it('keeps a missing referral label open with translated recovery advice', async () => {
    const error = new ApiError('Referral link not found', 404)
    vi.mocked(updateReferralLink).mockRejectedValueOnce(error)
    render(
      <ReferralLinksManager
        initialLinks={[link]}
        initialPageInfo={null}
        hasPlusTier={false}
      />,
    )
    press('Edit label')
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Revised' } })
    press('Save')
    await waitFor(() =>
      expect(onError).toHaveBeenCalledWith(error, {
        fallback: 'This entry is no longer available. Copy your changes before reloading.',
        useServerMessage: false,
      }),
    )
    expect(screen.getByRole('textbox')).toHaveValue('Revised')
    expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled()
  })

  it('moves to the label field and to the confirm button', () => {
    render(
      <ReferralLinksManager
        initialLinks={[link]}
        initialPageInfo={null}
        hasPlusTier={false}
      />,
    )
    press('Edit label')
    expect(screen.getByRole('textbox')).toHaveFocus()
    press('Cancel')
    expect(screen.getByRole('button', { name: 'Edit label' })).toHaveFocus()
    press('Delete')
    expect(screen.getByRole('button', { name: 'Confirm' })).toHaveFocus()
  })
})
