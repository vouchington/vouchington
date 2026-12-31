import '@/test-helpers/next-navigation.mock-support'
import { configure, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { CommunityMember } from '@/types/api-responses'
import { loadJsonMessages } from '@/lib/i18n/load-json-messages'
import { mergeMessages } from '@/lib/i18n/use-translations'
import { LocaleProvider } from '@/lib/i18n/ui-locale-context'

// Components use data-pw (not data-testid) per project conventions.
configure({ testIdAttribute: 'data-pw' })
import { makeCommunity } from '@/test-helpers/api-responses/communities'
import type { CommunityMembersManagerState } from '../use-community-members-manager'
import { BanDialog } from '../community-ban-dialog'

const member: CommunityMember = {
  __entity_type: 'community_member',
  id: 'm-1',
  community_id: 'community-1',
  user_id: 'u-2',
  role: 'member',
  approved_by_id: null,
  created_at: '2026-01-01T00:00:00.000Z',
  updated_at: '2026-01-01T00:00:00.000Z',
  removed_at: null,
  removed_by_id: null,
}

function makeState(
  overrides: Partial<CommunityMembersManagerState> = {},
): CommunityMembersManagerState {
  return {
    banDialogUserId: member.user_id,
    setBanDialogUserId: vi.fn<(id: string | null) => void>(),
    handleBan: vi.fn<
      (userId: string, opts?: { reason?: string; expiresAt?: string }) => Promise<void>
    >(() => Promise.resolve()),
    loading: new Map(),
    ...overrides,
  } as unknown as CommunityMembersManagerState
}

describe('BanDialog', () => {
  afterEach(() => {
    vi.clearAllMocks()
  })

  it('submits a permanent ban with a reason (no expiry)', async () => {
    const handleBan = vi.fn<
      (userId: string, opts?: { reason?: string; expiresAt?: string }) => Promise<void>
    >(() => Promise.resolve())
    render(
      <BanDialog
        banLoading={false}
        community={makeCommunity()}
        member={member}
        state={makeState({ handleBan })}
        username='spammer'
      />,
    )

    fireEvent.change(screen.getByTestId('community-ban-reason'), { target: { value: 'spamming' } })
    fireEvent.click(screen.getByTestId('community-ban-confirm'))

    await waitFor(() =>
      expect(handleBan).toHaveBeenCalledWith('u-2', { reason: 'spamming', expiresAt: undefined }),
    )
  })

  it('names the action and duration in Spanish', async () => {
    mergeMessages('es', await loadJsonMessages('es'))
    render(
      <LocaleProvider locale='es'>
        <BanDialog
          banLoading={false}
          community={makeCommunity()}
          member={member}
          state={makeState()}
          username='spammer'
        />
      </LocaleProvider>,
    )
    expect(screen.getByTestId('community-ban-button')).toHaveTextContent('Banear')
    expect(screen.getByRole('combobox', { name: 'Duración del baneo' })).toHaveAttribute(
      'aria-label',
      'Duración del baneo',
    )
  })

  it('shows a loading label while banning', () => {
    render(
      <BanDialog
        banLoading
        community={makeCommunity()}
        member={member}
        state={makeState()}
        username='spammer'
      />,
    )
    expect(screen.getByText('Banning…')).toBeInTheDocument()
  })

  it('asks before discarding a ban reason', () => {
    const state = makeState()
    render(
      <BanDialog
        banLoading={false}
        community={makeCommunity()}
        member={member}
        state={state}
      />,
    )
    const reason = screen.getByTestId('community-ban-reason')
    fireEvent.change(reason, { target: { value: 'draft' } })
    fireEvent.keyDown(reason, { key: 'Escape' })
    expect(screen.getByRole('alertdialog', { name: 'Discard your changes?' })).toBeVisible()
    expect(state.setBanDialogUserId).not.toHaveBeenCalled()
  })
})
