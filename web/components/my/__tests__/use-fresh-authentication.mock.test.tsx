import { act, renderHook } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ReactNode } from 'react'
import type { MfaStatus } from '@/types/user'
import { FreshProofProvider } from '../fresh-proof-provider'

vi.mock(
  import('@/lib/api/client'),
  () =>
    ({
      getMfaStatusClient: vi.fn<VitestLooseMock>(),
    }) as unknown as typeof import('@/lib/api/client'),
)
vi.mock(import('@/lib/on-error'), () => ({
  default: vi.fn<typeof import('@/lib/on-error').default>(),
}))

import { useFreshAuthentication } from '../use-fresh-authentication'
import { getMfaStatusClient } from '@/lib/api/client'
import onError from '@/lib/on-error'

const status: MfaStatus = { has_mfa: false, passkeys_count: 0, totp_count: 0 }

describe('fresh authentication request ownership', () => {
  beforeEach(() => vi.clearAllMocks())

  it('leaves the settings action untouched when method discovery fails', async () => {
    const failure = new Error('Method discovery unavailable')
    vi.mocked(getMfaStatusClient).mockRejectedValueOnce(failure)
    const { result } = renderHook(() => useFreshAuthentication())
    await act(async () => {
      await expect(result.current.requestAuthentication()).resolves.toBeNull()
    })
    expect(result.current.dialogProps.open).toBe(false)
    expect(onError).toHaveBeenCalledWith(
      failure,
      expect.objectContaining({
        tags: { form: 'account-reauth' },
      }),
    )
  })

  it('offers the methods of the latest page status', () => {
    const { result, rerender } = renderHook(props => useFreshAuthentication(props.status), {
      initialProps: { status },
    })
    rerender({ status: { has_mfa: true, passkeys_count: 0, totp_count: 1 } })
    expect(result.current.dialogProps.mfaStatus.totp_count).toBe(1)
  })

  it('cancels an open confirmation when its settings component unmounts', async () => {
    const { result, unmount } = renderHook(() => useFreshAuthentication(status))
    let pending!: Promise<string | null>
    act(() => {
      pending = result.current.requestAuthentication()
    })
    unmount()
    await expect(pending).resolves.toBeNull()
    await expect(result.current.requestAuthentication()).resolves.toBeNull()
  })

  it('settles discovery when the initiating settings component unmounts', async () => {
    const discovery = Promise.withResolvers<MfaStatus>()
    vi.mocked(getMfaStatusClient).mockReturnValueOnce(discovery.promise)
    const { result, unmount } = renderHook(() => useFreshAuthentication())
    const pending = result.current.requestAuthentication()
    unmount()
    discovery.resolve(status)
    await expect(pending).resolves.toBeNull()
  })

  it('ignores a cancelled confirmation completing after another request opens', async () => {
    const { result } = renderHook(() => useFreshAuthentication(status))
    let first!: Promise<string | null>
    act(() => {
      first = result.current.requestAuthentication()
    })
    const cancelled = result.current.dialogProps
    act(() => cancelled.onClose())
    await expect(first).resolves.toBeNull()

    let second!: Promise<string | null>
    act(() => {
      second = result.current.requestAuthentication()
    })
    const current = result.current.dialogProps
    act(() => {
      cancelled.onVerified('cancelled-proof')
      cancelled.onClose()
    })
    expect(result.current.dialogProps.open).toBe(true)
    act(() => current.onVerified('current-proof'))
    await expect(second).resolves.toBe('current-proof')
    expect(result.current.dialogProps.open).toBe(false)
  })

  it('settles replaced requests and ignores their later callbacks', async () => {
    const { result } = renderHook(() => useFreshAuthentication(status))
    let first!: Promise<string | null>
    act(() => {
      first = result.current.requestAuthentication()
    })
    const replaced = result.current.dialogProps
    let second!: Promise<string | null>
    act(() => {
      second = result.current.requestAuthentication()
    })
    await expect(first).resolves.toBeNull()
    act(() => replaced.onVerified('replaced-proof'))
    act(() => result.current.dialogProps.onClose())
    await expect(second).resolves.toBeNull()
  })

  describe('shared unused proof', () => {
    const wrapper = ({ children }: { children: ReactNode }) => (
      <FreshProofProvider>{children}</FreshProofProvider>
    )

    it('hands a verified proof to a later request in another section until it is used', async () => {
      const { result } = renderHook(
        () => ({ passkeys: useFreshAuthentication(status), totp: useFreshAuthentication(status) }),
        { wrapper },
      )
      let first!: Promise<string | null>
      act(() => {
        first = result.current.passkeys.requestAuthentication()
      })
      act(() => result.current.passkeys.dialogProps.onVerified('shared-proof', 300))
      await expect(first).resolves.toBe('shared-proof')

      await expect(result.current.totp.requestAuthentication()).resolves.toBe('shared-proof')
      expect(result.current.totp.dialogProps.open).toBe(false)
    })

    it('asks again once the server-reported lifetime has passed', async () => {
      vi.useFakeTimers({ toFake: ['Date'] })
      try {
        const { result } = renderHook(() => useFreshAuthentication(status), { wrapper })
        let first!: Promise<string | null>
        act(() => {
          first = result.current.requestAuthentication()
        })
        act(() => result.current.dialogProps.onVerified('short-proof', 10))
        await first
        vi.setSystemTime(Date.now() + 10_000)
        act(() => {
          void result.current.requestAuthentication()
        })
        expect(result.current.dialogProps.open).toBe(true)
      } finally {
        vi.useRealTimers()
      }
    })
  })
})
