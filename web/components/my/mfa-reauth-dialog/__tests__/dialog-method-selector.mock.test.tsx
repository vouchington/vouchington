import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ReAuthMethods } from '@/lib/api/client'

const mocks = vi.hoisted(() => ({
  methods: vi.fn<typeof import('@/lib/api/client').getReAuthMethods>(),
  verifyEmail: vi.fn<VitestLooseMock>(),
  verifyTotp: vi.fn<VitestLooseMock>(),
  onVerified: vi.fn<VitestLooseMock>(),
  sendEmail: vi.fn<VitestLooseMock>(),
}))
vi.mock(import('@/lib/api/client'), () => ({
  getReAuthMethods: mocks.methods,
  verifyReAuthEmail: mocks.verifyEmail,
  verifyReAuthTotp: mocks.verifyTotp,
  requestReAuthEmail: mocks.sendEmail,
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
        onVerified={(token, ttl) => mocks.onVerified(token, ttl)}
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

  it('hands the server proof lifetime to the caller after an authenticator code', async () => {
    mocks.verifyTotp.mockResolvedValue({ re_auth_token: 'proof-totp' })
    await renderDialog({
      has_totp: true,
      has_email: false,
      has_passkey: false,
      proof_ttl_seconds: 123,
      providers: [],
    })
    fireEvent.change(await screen.findByRole('textbox'), { target: { value: '123456' } })
    await waitFor(() => expect(mocks.onVerified).toHaveBeenCalledWith('proof-totp', 123))
  })

  it('hands the server proof lifetime to the caller after an email code', async () => {
    mocks.verifyEmail.mockResolvedValue({ re_auth_token: 'proof-email' })
    mocks.sendEmail.mockResolvedValue({
      email_address: 'tests+mfa-reauth@voucha.ai',
      resend_after_seconds: 60,
    })
    await renderDialog({
      has_totp: false,
      has_email: true,
      has_passkey: false,
      proof_ttl_seconds: 77,
      providers: [],
    })
    fireEvent.click(await screen.findByRole('button', { name: /send/i }))
    fireEvent.change(await screen.findByRole('textbox'), { target: { value: 'ABCDEFGH23' } })
    fireEvent.click(screen.getByRole('button', { name: 'Verify' }))
    await waitFor(() => expect(mocks.onVerified).toHaveBeenCalledWith('proof-email', 77))
  })
})
