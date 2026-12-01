import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryLockManager } from '@/test-helpers/memory-lock-manager'
import { clearPushBinding } from '@/lib/push-service-worker'
import {
  clearRuntimePublicConfigForTest,
  setRuntimePublicConfigForTest,
} from '@/test-helpers/runtime-public-config'
import { useNotificationPushActions } from '../use-notification-push-actions'
import { bootstrapPushBinding, registerAndSavePush } from '../push-registration'

const toastErrorMock = vi.hoisted(() => vi.fn<(message: string) => void>())
type SonnerModule = typeof import('sonner')

vi.mock(import('sonner'), async importOriginal => {
  const actual = await importOriginal<SonnerModule>()
  return {
    ...actual,
    toast: Object.assign(vi.fn<VitestLooseMock>(), actual.toast, { error: toastErrorMock }),
  }
})

vi.mock(import('@/lib/api/client/my'), () => ({
  createMyWebPushSubscription: vi.fn<VitestLooseMock>(),
  deleteMyWebPushSubscription: vi.fn<VitestLooseMock>(),
  getMyWebPushSubscriptionsClient: vi.fn<VitestLooseMock>(),
}))

vi.mock(import('@/lib/push-service-worker'), () => ({
  clearPushBinding: vi.fn<VitestLooseMock>(),
}))

vi.mock(import('@vouchington/utils/service-worker-activation'), () => ({
  waitForActiveServiceWorker: vi.fn<VitestLooseMock>(async registration => registration),
}))

vi.mock(import('../push-registration'), () => ({
  bootstrapPushBinding: vi.fn<VitestLooseMock>(),
  registerAndSavePush: vi.fn<VitestLooseMock>(),
}))

describe('useNotificationPushActions failures', () => {
  beforeEach(() => {
    toastErrorMock.mockClear()
    vi.mocked(bootstrapPushBinding).mockResolvedValue(null)
    Object.defineProperty(navigator, 'locks', {
      configurable: true,
      value: new MemoryLockManager(),
    })
  })

  afterEach(() => {
    clearRuntimePublicConfigForTest()
  })

  it('shows the fallback when registering push fails', async () => {
    setRuntimePublicConfigForTest({ webPushPublicKey: 'runtime-push-key' })
    Object.defineProperty(window, 'Notification', {
      configurable: true,
      value: { permission: 'granted', requestPermission: vi.fn<VitestLooseMock>() },
    })
    Object.defineProperty(window, 'PushManager', {
      configurable: true,
      value: vi.fn<VitestLooseMock>(),
    })
    Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: {} })
    vi.mocked(registerAndSavePush).mockRejectedValueOnce(new TypeError('Failed to fetch'))
    const { result } = renderHook(() => useNotificationPushActions([]))

    await act(() => result.current.handleEnablePush())

    expect(toastErrorMock).toHaveBeenCalledWith('Failed to enable push notifications.')
    expect(result.current.pushStatus).toBe('idle')
  })

  it('shows the fallback when disabling push fails', async () => {
    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      value: {
        getRegistration: vi
          .fn<VitestLooseMock>()
          .mockResolvedValue({ active: {}, pushManager: {} }),
      },
    })
    vi.mocked(clearPushBinding).mockRejectedValue(new TypeError('Failed to fetch'))
    const { result } = renderHook(() => useNotificationPushActions([]))

    await act(() => result.current.handleDisablePush())

    expect(toastErrorMock).toHaveBeenCalledWith('Failed to disable push notifications.')
  })
})
