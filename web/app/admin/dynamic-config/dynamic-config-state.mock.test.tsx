import { ApiError } from '@vouchington/api-client'
import { useFieldEdit } from './use-field-edit'
import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  fetchDynamicConfigNamespace,
  fetchDynamicConfigNamespaceHistory,
  fetchDynamicConfigNamespaces,
  updateDynamicConfigNamespace,
} from '@/lib/api/client/dynamic-config'
import { toast } from 'sonner'
import { useDynamicConfigState } from './dynamic-config-state'

type DynamicConfigClient = typeof import('@/lib/api/client/dynamic-config')

vi.mock(import('@/lib/api/client/dynamic-config'), () => ({
  fetchDynamicConfigNamespace: vi.fn<DynamicConfigClient['fetchDynamicConfigNamespace']>(),
  fetchDynamicConfigNamespaceHistory:
    vi.fn<DynamicConfigClient['fetchDynamicConfigNamespaceHistory']>(),
  fetchDynamicConfigNamespaces: vi.fn<DynamicConfigClient['fetchDynamicConfigNamespaces']>(),
  updateDynamicConfigNamespace: vi.fn<DynamicConfigClient['updateDynamicConfigNamespace']>(),
}))

vi.mock(import('sonner'))

const mockedFetchNamespace = vi.mocked(fetchDynamicConfigNamespace)
const mockedFetchHistory = vi.mocked(fetchDynamicConfigNamespaceHistory)
const mockedFetchNamespaces = vi.mocked(fetchDynamicConfigNamespaces)
const mockedUpdateNamespace = vi.mocked(updateDynamicConfigNamespace)
const mockedToast = vi.mocked(toast)

const featureFlagsNamespace = {
  namespace: 'feature-flags',
  label: 'Feature Flags',
  description: 'Runtime feature toggles',
  field_count: 1,
  can_view: true,
  can_update: true,
  config: { memberships: false },
  fields: [
    {
      name: 'memberships',
      type: 'boolean' as const,
      value: false,
      default_value: false,
      description: 'memberships',
    },
  ],
}

async function assertRejection(save: Promise<void>, error: ApiError) {
  await expect(save).rejects.toBe(error)
}

function deferredUpdate() {
  return Promise.withResolvers<Awaited<ReturnType<typeof updateDynamicConfigNamespace>>>()
}

const recaptcha = { ...featureFlagsNamespace, namespace: 'recaptcha-config', label: 'reCAPTCHA' }
const updated = {
  changed: true,
  namespace: {
    ...featureFlagsNamespace,
    config: { memberships: true },
    fields: [{ ...featureFlagsNamespace.fields[0]!, value: true }],
  },
}

describe('useDynamicConfigState', () => {
  beforeEach(() => {
    mockedFetchNamespaces.mockResolvedValue({ namespaces: [featureFlagsNamespace, recaptcha] })
    mockedFetchNamespace.mockImplementation(async namespace => ({
      namespace: namespace === 'recaptcha-config' ? recaptcha : featureFlagsNamespace,
    }))
    mockedFetchHistory.mockResolvedValue({ history: [] })
    mockedUpdateNamespace.mockResolvedValue(updated)
  })

  afterEach(() => {
    vi.clearAllMocks()
  })

  it('loads namespace summaries, first namespace details, and history', async () => {
    const { result } = renderHook(() => useDynamicConfigState())

    await waitFor(() => expect(result.current.loading).toBe(false))

    expect(result.current.activeNamespace).toBe('feature-flags')
    expect(result.current.namespaces).toHaveLength(2)
    expect(result.current.details?.namespace).toBe('feature-flags')
    expect(mockedFetchHistory).toHaveBeenCalledWith('feature-flags')
  })

  it('selects another namespace', async () => {
    const { result } = renderHook(() => useDynamicConfigState())
    await waitFor(() => expect(result.current.loading).toBe(false))

    await act(async () => {
      await result.current.selectNamespace('recaptcha-config')
    })

    expect(result.current.activeNamespace).toBe('recaptcha-config')
    await waitFor(() => expect(result.current.details?.label).toBe('reCAPTCHA'))
  })

  it('ignores stale refresh responses after manually switching namespaces', async () => {
    const staleDetails =
      Promise.withResolvers<
        Awaited<ReturnType<DynamicConfigClient['fetchDynamicConfigNamespace']>>
      >()
    const staleHistory =
      Promise.withResolvers<
        Awaited<ReturnType<DynamicConfigClient['fetchDynamicConfigNamespaceHistory']>>
      >()

    const { result } = renderHook(() => useDynamicConfigState())
    await waitFor(() => expect(result.current.loading).toBe(false))
    vi.clearAllMocks()

    mockedFetchNamespace.mockImplementation(namespace => {
      if (namespace === 'feature-flags') return staleDetails.promise
      return Promise.resolve({ namespace: recaptcha })
    })
    mockedFetchHistory.mockImplementation(namespace => {
      if (namespace === 'feature-flags') return staleHistory.promise
      return Promise.resolve({ history: [] })
    })

    act(() => {
      void result.current.loadData()
    })
    await waitFor(() => expect(mockedFetchNamespace).toHaveBeenCalledWith('feature-flags'))

    await act(async () => {
      await result.current.selectNamespace('recaptcha-config')
    })

    await act(async () => {
      staleDetails.resolve({ namespace: featureFlagsNamespace })
      staleHistory.resolve({ history: [] })
      await Promise.all([staleDetails.promise, staleHistory.promise])
    })

    expect(result.current.activeNamespace).toBe('recaptcha-config')
    expect(result.current.details?.namespace).toBe('recaptcha-config')
  })

  it('updates a field and reloads history', async () => {
    const { result } = renderHook(() => useDynamicConfigState())
    await waitFor(() => expect(result.current.loading).toBe(false))

    await act(async () => {
      await result.current.updateField('memberships', true, false)
    })

    expect(mockedUpdateNamespace).toHaveBeenCalledWith(
      'feature-flags',
      { memberships: true },
      { memberships: false },
    )
    expect(mockedToast.success).toHaveBeenCalledWith('Dynamic config updated')
    expect(result.current.details?.config.memberships).toBe(true)
  })

  it('commits the draft and retries against the saved value when history fails', async () => {
    const { result } = renderHook(() => {
      const state = useDynamicConfigState()
      const edit = useFieldEdit(
        state.details?.fields[0] ?? featureFlagsNamespace.fields[0]!,
        state.updateField,
      )
      return { state, edit }
    })
    await waitFor(() => expect(result.current.state.loading).toBe(false))
    mockedFetchHistory.mockRejectedValueOnce(new Error('offline'))
    act(() => result.current.edit.setDraft('true'))
    await act(() => result.current.edit.save(true))
    expect(mockedToast.success).toHaveBeenCalledWith('Dynamic config updated')
    expect(mockedToast.error).toHaveBeenCalledWith('Failed to load history')
    expect(result.current.edit.showBaseline).toBe(false)
    expect(result.current.edit.baseline).toBe(true)
    await act(() => result.current.edit.save(false))
    expect(mockedUpdateNamespace).toHaveBeenLastCalledWith(
      'feature-flags',
      { memberships: false },
      { memberships: true },
    )
  })

  it.each([
    [
      new ApiError('Conflict', 409, {
        code: 'DYNAMIC_CONFIG_CONFLICT',
        current: { memberships: true },
      }),
      'Another admin',
    ],
    [
      new ApiError('Saved', 500, { code: 'DYNAMIC_CONFIG_SAVED_WITHOUT_HISTORY' }),
      'history entry is missing',
    ],
  ] as const)('names the original setting after a switch for %s', async (error, message) => {
    const pending = deferredUpdate()
    mockedUpdateNamespace.mockReturnValueOnce(pending.promise)
    const { result } = renderHook(() => useDynamicConfigState())
    await waitFor(() => expect(result.current.loading).toBe(false))
    await act(async () => {
      const rejected = assertRejection(
        result.current.updateField('memberships', true, false),
        error,
      )
      await result.current.selectNamespace('recaptcha-config')
      pending.reject(error)
      await rejected
    })
    expect(mockedToast.error).toHaveBeenCalledWith(
      expect.stringContaining('feature-flags.memberships'),
      { description: expect.stringContaining(message) },
    )
  })

  it('keeps the newer snapshot when the first save resolves last', async () => {
    const pending = deferredUpdate()
    mockedUpdateNamespace.mockReturnValueOnce(pending.promise)
    const { result } = renderHook(() => useDynamicConfigState())
    await waitFor(() => expect(result.current.loading).toBe(false))
    await act(async () => {
      const first = result.current.updateField('other', true, false)
      await result.current.updateField('memberships', true, false)
      pending.resolve({
        changed: true,
        namespace: { ...featureFlagsNamespace, config: { memberships: false, other: true } },
      })
      await first
    })
    expect(result.current.details?.config.memberships).toBe(true)
  })

  it('ignores stale save responses after switching namespaces', async () => {
    const update = deferredUpdate()
    mockedUpdateNamespace.mockReturnValueOnce(update.promise)

    const { result } = renderHook(() => useDynamicConfigState())
    await waitFor(() => expect(result.current.loading).toBe(false))

    let savePromise: Promise<void>
    act(() => {
      savePromise = result.current.updateField('memberships', true, false)
    })

    await act(async () => {
      await result.current.selectNamespace('recaptcha-config')
    })

    await act(async () => {
      update.resolve(updated)
      await savePromise!
    })

    expect(result.current.activeNamespace).toBe('recaptcha-config')
    expect(result.current.details?.namespace).toBe('recaptcha-config')
  })

  it('skips background refresh while a save is in flight', async () => {
    const update = deferredUpdate()
    mockedUpdateNamespace.mockReturnValueOnce(update.promise)

    const { result } = renderHook(() => useDynamicConfigState())
    await waitFor(() => expect(result.current.loading).toBe(false))
    vi.clearAllMocks()

    let savePromise: Promise<void>
    act(() => {
      savePromise = result.current.updateField('memberships', true, false)
    })
    await waitFor(() => expect(mockedUpdateNamespace).toHaveBeenCalledOnce())

    await act(async () => {
      await result.current.loadData()
    })

    expect(mockedFetchNamespaces).not.toHaveBeenCalled()

    await act(async () => {
      update.resolve(updated)
      await savePromise!
    })
  })

  it('surfaces load failures', async () => {
    mockedFetchNamespaces.mockRejectedValueOnce(new Error('No config'))

    const { result } = renderHook(() => useDynamicConfigState())

    await waitFor(() => expect(result.current.loading).toBe(false))

    expect(mockedToast.error).toHaveBeenCalledWith('Failed to load dynamic config')
    expect(result.current.namespaces).toEqual([])
  })
})
