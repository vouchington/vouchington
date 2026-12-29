import { fireEvent, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { navMockModule } from '@/test-helpers/next-navigation-mock'
import { asksThenStays, renderWithSiteLink, typeInto } from '@/test-helpers/unsaved-changes'
import { grantIdentityVerificationAttempt } from '@/lib/api/client/identity-verification'
import { suspendUser } from '@/lib/api/client/users'
import { IdentityVerificationAttemptGrant } from '../identity-verification-attempt-grant'
import { UserAdminPanel } from '../user-admin-panel'
import type { User } from '@/types/user'

vi.mock(import('next/navigation'), () => navMockModule)
vi.mock(import('@/lib/api/client/identity-verification'), () => ({
  grantIdentityVerificationAttempt: vi.fn<VitestLooseMock>(),
}))
vi.mock(import('@/lib/api/client/users'), () => ({
  suspendUser: vi.fn<VitestLooseMock>(),
  unsuspendUser: vi.fn<VitestLooseMock>(),
}))
vi.mock(import('../user-admin-warnings-card'), () => ({ UserAdminWarningsCard: () => <span /> }))
vi.mock(import('../user-preservation-hold-card'), () => ({
  UserPreservationHoldCard: () => <span />,
}))

const user: User = {
  account_type: null,
  id: 'user-1',
  username: 'alice',
  email_address: 'tests+alice@voucha.ai',
  roles: [],
}

describe('user administration with unsent text', () => {
  it('asks about a support note until the retry is granted', async () => {
    vi.mocked(grantIdentityVerificationAttempt).mockResolvedValue(undefined as never)
    renderWithSiteLink(<IdentityVerificationAttemptGrant userId='user-1' />)
    typeInto('Support note', 'Blurry photo')
    expect(asksThenStays()).toBe(true)
    typeInto('Support note', '')
    expect(asksThenStays()).toBe(false)
    typeInto('Support note', 'Blurry photo')
    fireEvent.click(document.querySelector('[data-pw="user-admin-grant-identity-attempt-button"]')!)
    await waitFor(() => expect(screen.getByLabelText('Support note')).toHaveValue(''))
    expect(asksThenStays()).toBe(false)
  })

  it('asks about a suspension reason until the user is suspended', async () => {
    vi.mocked(suspendUser).mockResolvedValue({
      user: { ...user, suspended_at: '2026-01-01T00:00:00Z', suspended_reason: 'Spam' },
    } as never)
    renderWithSiteLink(<UserAdminPanel user={user} />)
    typeInto('Suspension reason', 'Spam')
    expect(asksThenStays()).toBe(true)
    typeInto('Suspension reason', '')
    expect(asksThenStays()).toBe(false)
    typeInto('Suspension reason', 'Spam')
    fireEvent.click(screen.getByRole('button', { name: 'Suspend' }))
    await waitFor(() => expect(screen.queryByLabelText('Suspension reason')).toBeNull())
    expect(asksThenStays()).toBe(false)
  })
})
