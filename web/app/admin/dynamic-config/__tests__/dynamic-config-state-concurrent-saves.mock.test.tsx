import { ApiError } from '@vouchington/api-client'
import { act, renderHook, waitFor, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import * as api from '@/lib/api/client/dynamic-config'
import { useDynamicConfigState } from '../dynamic-config-state'
import { DynamicConfigNamespacePanel } from '../namespace-panel'

vi.mock(import('@/lib/api/client/dynamic-config'))

function snapshot(a: number, b: number) {
  const config = { a, b }
  return {
    namespace: 'limits',
    label: 'Limits',
    description: 'Limits',
    field_count: 2,
    can_view: true,
    can_update: true,
    config,
    fields: Object.entries(config).map(([name, value]) => ({
      name,
      value,
      type: 'number' as const,
      default_value: 0,
      description: name,
    })),
  }
}

function entry(id: string) {
  return {
    id,
    namespace: 'limits',
    changed_by: null,
    previous_fields: {},
    next_fields: {},
    changed_fields: {},
    created_at: '2026-10-23T08:30:00.000Z',
  }
}

describe('concurrent config saves', () => {
  it.each(['success', 'missing history', 'same field'])(
    'keeps committed values after a late %s response',
    async outcome => {
      const initial = snapshot(0, 0)
      vi.mocked(api.fetchDynamicConfigNamespaces).mockResolvedValue({ namespaces: [initial] })
      vi.mocked(api.fetchDynamicConfigNamespace).mockResolvedValue({ namespace: initial })
      const history = vi.mocked(api.fetchDynamicConfigNamespaceHistory).mockReset()
      history.mockResolvedValueOnce({ history: [] })
      const { result } = renderHook(useDynamicConfigState)
      await waitFor(() => expect(result.current.loading).toBe(false))
      const first =
        Promise.withResolvers<Awaited<ReturnType<typeof api.updateDynamicConfigNamespace>>>()
      const same = outcome === 'same field'
      vi.mocked(api.updateDynamicConfigNamespace)
        .mockReturnValueOnce(first.promise)
        .mockResolvedValueOnce({ changed: true, namespace: same ? snapshot(2, 0) : snapshot(0, 2) })
      const both = [entry('first'), entry('second')]
      history
        .mockResolvedValueOnce({ history: [entry('second')] })
        .mockResolvedValueOnce({ history: both })
      await act(async () => {
        const early = result.current.updateField('a', 1, 0).catch((err: unknown) => err)
        await result.current.updateField(same ? 'a' : 'b', 2, 0)
        const error =
          outcome === 'missing history'
            ? new ApiError('Saved', 500, { code: 'DYNAMIC_CONFIG_SAVED_WITHOUT_HISTORY' })
            : undefined
        if (error) first.reject(error)
        else first.resolve({ changed: true, namespace: snapshot(1, 0) })
        expect(await early).toBe(error)
      })
      const expected = same ? snapshot(2, 0) : snapshot(1, 2)
      expect(result.current.details?.config).toEqual(expected.config)
      expect(result.current.details?.fields).toEqual(expected.fields)
      expect(result.current.history).toEqual(
        outcome === 'missing history' ? [entry('second')] : both,
      )
    },
  )

  it('keeps a late write when a missing-history reread returns stale data', async () => {
    const initial = snapshot(0, 0)
    vi.mocked(api.fetchDynamicConfigNamespaces).mockResolvedValue({ namespaces: [initial] })
    vi.mocked(api.fetchDynamicConfigNamespaceHistory).mockReset().mockResolvedValue({ history: [] })
    const reread = Promise.withResolvers<{ namespace: api.DynamicConfigNamespace }>()
    const started = Promise.withResolvers<void>()
    vi.mocked(api.fetchDynamicConfigNamespace)
      .mockReset()
      .mockResolvedValueOnce({ namespace: initial })
      .mockImplementationOnce(() => {
        started.resolve()
        return reread.promise
      })
    const { result } = renderHook(useDynamicConfigState)
    await waitFor(() => expect(result.current.loading).toBe(false))
    const first =
      Promise.withResolvers<Awaited<ReturnType<typeof api.updateDynamicConfigNamespace>>>()
    const error = new ApiError('Saved', 500, { code: 'DYNAMIC_CONFIG_SAVED_WITHOUT_HISTORY' })
    vi.mocked(api.updateDynamicConfigNamespace)
      .mockReturnValueOnce(first.promise)
      .mockRejectedValueOnce(error)
    await act(async () => {
      const a = result.current.updateField('a', 1, 0)
      const b = result.current.updateField('b', 2, 0).catch((err: unknown) => err)
      await started.promise
      first.resolve({ changed: true, namespace: snapshot(1, 2) })
      await a
      reread.resolve({ namespace: snapshot(0, 2) })
      expect(await b).toBe(error)
    })
    expect(result.current.details).toEqual(snapshot(1, 2))
  })

  it.each(['ai-model-routing', 'limits'])(
    'scopes the routing lock during a save in %s',
    namespace => {
      render(
        <DynamicConfigNamespacePanel
          details={{ ...snapshot(0, 0), namespace: 'ai-model-routing' }}
          history={[]}
          loading={false}
          savingFields={{ [`${namespace}.a`]: true }}
          updateField={vi.fn<ReturnType<typeof useDynamicConfigState>['updateField']>()}
        />,
      )
      const other = screen.getByRole('textbox', { name: 'b' })
      expect(other.hasAttribute('disabled')).toBe(namespace === 'ai-model-routing')
    },
  )
})
