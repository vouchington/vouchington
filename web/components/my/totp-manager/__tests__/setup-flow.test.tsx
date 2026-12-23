import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { TotpSetupFlow, type TotpSetupData } from '@/components/my/totp-manager/setup-flow'

function makeSetupData(): TotpSetupData {
  return {
    authenticator: {
      id: 'authenticator-1',
      created_at: '2026-06-14T00:00:00.000Z',
      name: 'Test authenticator',
    },
    secret: 'JBSWY3DPEHPK3PXP',
    uri: 'otpauth://totp/Vouchington:tests+totp-setup-flow@voucha.ai?secret=JBSWY3DPEHPK3PXP',
  }
}

function makeSetupFlowProps(
  overrides: Partial<React.ComponentProps<typeof TotpSetupFlow>> = {},
): React.ComponentProps<typeof TotpSetupFlow> {
  return {
    loading: false,
    setupCode: '',
    setupVerificationProof: null,
    setupData: null,
    setupName: '',
    onStartSetup: vi.fn<(e: React.SubmitEvent<HTMLFormElement>) => void>(),
    onConfirmSetup: vi.fn<() => void>(),
    onVerifySetup: vi.fn<(code: string) => void>(),
    onCancelSetup: vi.fn<() => void>(),
    setSetupCode: vi.fn<(code: string) => void>(),
    setSetupName: vi.fn<(name: string) => void>(),
    ...overrides,
  }
}

function renderSetupFlow(overrides: Partial<React.ComponentProps<typeof TotpSetupFlow>> = {}) {
  const props = makeSetupFlowProps(overrides)

  return render(<TotpSetupFlow {...props} />)
}

describe('TOTP setup flow', () => {
  it('labels the optional authenticator name input with the visible label', () => {
    renderSetupFlow()

    expect(
      screen.getByRole('textbox', {
        name: 'Authenticator name (optional)',
      }),
    ).toBeInTheDocument()
  })

  it('labels the setup code input with the visible instruction', () => {
    renderSetupFlow({ setupData: makeSetupData(), setupVerificationProof: 'fresh-proof' })

    expect(
      screen.getByRole('textbox', {
        name: 'Enter the 6-digit code from your authenticator app to confirm',
      }),
    ).toBeInTheDocument()
  })

  it('uses unique control ids when repeated setup flows render', () => {
    render(
      <>
        <TotpSetupFlow {...makeSetupFlowProps()} />
        <TotpSetupFlow {...makeSetupFlowProps()} />
        <TotpSetupFlow
          {...makeSetupFlowProps({
            setupData: makeSetupData(),
            setupVerificationProof: 'fresh-proof',
          })}
        />
        <TotpSetupFlow
          {...makeSetupFlowProps({
            setupData: makeSetupData(),
            setupVerificationProof: 'fresh-proof',
          })}
        />
      </>,
    )

    const ids = [
      ...screen.getAllByRole('textbox', {
        name: 'Authenticator name (optional)',
      }),
      ...screen.getAllByRole('textbox', {
        name: 'Enter the 6-digit code from your authenticator app to confirm',
      }),
    ].map(input => input.id)

    expect(ids.every(Boolean)).toBe(true)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('requests fresh confirmation before displaying the enrollment code field', () => {
    const onConfirmSetup = vi.fn<() => void>()
    renderSetupFlow({ setupData: makeSetupData(), onConfirmSetup })

    expect(screen.queryByRole('textbox', { name: /Enter the 6-digit code/ })).toBeNull()
    screen.getByRole('button', { name: 'Confirm' }).click()
    expect(onConfirmSetup).toHaveBeenCalledOnce()
  })
})
