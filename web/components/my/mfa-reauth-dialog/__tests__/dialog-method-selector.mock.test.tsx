import { act, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ReAuthMethods } from '@/lib/api/client'

const mocks = vi.hoisted(() => ({
  methods: vi.fn<typeof import('@/lib/api/client').getReAuthMethods>(),
}))
vi.mock(import('@/lib/api/client'), () => ({
  getReAuthMethods: mocks.methods,
  verifyReAuthEmail: vi.fn<VitestLooseMock>(),
  verifyReAuthTotp: vi.fn<VitestLooseMock>(),
  sendReAuthEmail: vi.fn<VitestLooseMock>(),
}))

import { MfaReauthDialog } from '../../mfa-reauth-dialog'

const status = { has_mfa: false, passkeys_count: 0, totp_count: 0 }

async function renderDialog(methods: ReAuthMethods) {
  mocks.methods.mockResolvedValue(methods)
  await act(async () => {
    render(
      <MfaReauthDialog
        open
        mfaStatus={status}
        onVerified={() => {}}
        onClose={() => {}}
      />,
    )
  })
}

describe('MfaReauthDialog method selector', () => {
  beforeEach(() => vi.resetAllMocks())

  it('shows the lone email method as its pane, not as a selector button', async () => {
    await renderDialog({
      has_totp: false,
      has_email: true,
      has_passkey: false,
      proof_ttl_seconds: 300,
      providers: [],
    })
    expect(await screen.findByRole('button', { name: /send/i })).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Email verification' })).toBeNull()
  })

  it('offers a selector when more than one method is available', async () => {
    await renderDialog({
      has_totp: true,
      has_email: true,
      has_passkey: false,
      proof_ttl_seconds: 300,
      providers: [],
    })
    expect(await screen.findByRole('button', { name: 'Email verification' })).toBeVisible()
    expect(screen.getByRole('button', { name: 'Authenticator app' })).toBeVisible()
  })
})
