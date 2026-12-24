import { ApiError } from '@vouchington/api-client'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import {
  fetchDynamicConfigNamespace,
  updateDynamicConfigNamespace,
} from '@/lib/api/client/dynamic-config'
import { DynamicConfigFieldRow } from './field-row'
import type { UpdateField } from './use-field-edit'
import { useDynamicConfigState } from './dynamic-config-state'
import { DynamicConfigNamespacePanel } from './namespace-panel'

vi.mock(import('@/lib/api/client/dynamic-config'), () => {
  const config = {
    story_post_model_override: 'openai/luna:6',
    report_judgement_provider: 'anthropic',
  }
  const namespace = {
    namespace: 'ai-model-routing',
    label: 'AI Model Routing',
    description: 'Routing',
    field_count: 2,
    can_view: true,
    can_update: true,
    config,
    fields: Object.entries(config).map(([name, value]) => ({
      name,
      value,
      type: 'string' as const,
      description: name,
      default_value: name === 'report_judgement_provider' ? 'anthropic' : '',
    })),
  }
  return {
    fetchDynamicConfigNamespaces: async () => ({ namespaces: [namespace] }),
    fetchDynamicConfigNamespace: vi.fn<typeof fetchDynamicConfigNamespace>(async () => ({
      namespace,
    })),
    fetchDynamicConfigNamespaceHistory: async () => ({ history: [] }),
    updateDynamicConfigNamespace: vi.fn<typeof updateDynamicConfigNamespace>(async () => ({
      namespace,
      changed: true,
    })),
  }
})

function RoutingPanel() {
  const state = useDynamicConfigState()
  return <DynamicConfigNamespacePanel {...state} />
}

describe('versioned model routing', () => {
  it.each(['', 'openai/luna', 'claude/haiku'])(
    'saves the entire explicit override "%s"',
    async value => {
      render(<RoutingPanel />)
      const input = await screen.findByRole('textbox', { name: 'story_post_model_override' })
      fireEvent.change(input, { target: { value } })
      fireEvent.click(within(input.closest('tr')!).getByRole('button', { name: 'Save' }))
      await waitFor(() =>
        expect(updateDynamicConfigNamespace).toHaveBeenCalledWith(
          'ai-model-routing',
          {
            story_post_model_override: value,
          },
          { story_post_model_override: 'openai/luna:6' },
        ),
      )
    },
  )

  it('shows the stored value and retries the retained draft against it', async () => {
    vi.mocked(updateDynamicConfigNamespace).mockRejectedValueOnce(
      new ApiError('Conflict', 409, {
        code: 'DYNAMIC_CONFIG_CONFLICT',
        current: { story_post_model_override: 'openai/luna:7' },
      }),
    )
    render(<RoutingPanel />)
    const input = await screen.findByRole('textbox', { name: 'story_post_model_override' })
    const save = within(input.closest('tr')!).getByRole('button', { name: 'Save' })
    fireEvent.change(input, { target: { value: 'claude/haiku' } })
    fireEvent.click(save)
    expect(await screen.findByRole('alert')).toHaveTextContent('openai/luna:7')
    expect(input).toHaveValue('claude/haiku')
    fireEvent.click(save)
    await waitFor(() =>
      expect(updateDynamicConfigNamespace).toHaveBeenLastCalledWith(
        'ai-model-routing',
        { story_post_model_override: 'claude/haiku' },
        { story_post_model_override: 'openai/luna:7' },
      ),
    )
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull())
  })

  it('warns about a value that is not in effect and loads the stored value without replaying the save', async () => {
    render(<RoutingPanel />)
    const input = await screen.findByRole('textbox', { name: 'story_post_model_override' })
    const save = within(input.closest('tr')!).getByRole('button', { name: 'Save' })
    const read = vi.mocked(fetchDynamicConfigNamespace)
    const { namespace } = await read.getMockImplementation()!('ai-model-routing')
    const stored = 'openai/luna:8'
    read.mockResolvedValueOnce({
      namespace: {
        ...namespace,
        config: { ...namespace.config, story_post_model_override: stored },
        fields: namespace.fields.map(item =>
          item.name === 'story_post_model_override' ? { ...item, value: stored } : item,
        ),
      },
    })
    const patch = vi.mocked(updateDynamicConfigNamespace)
    patch.mockClear()
    patch.mockRejectedValueOnce(
      new ApiError('Saved', 500, { code: 'DYNAMIC_CONFIG_SAVED_NOT_APPLIED' }),
    )
    fireEvent.change(input, { target: { value: 'openai/luna:7' } })
    fireEvent.click(save)
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The setting was saved but is not in effect yet. Reload this page to apply it.',
    )
    expect(input).toHaveValue(stored)
    expect(save).toBeDisabled()
    expect(patch).toHaveBeenCalledTimes(1)
  })

  it('keeps a required provider nonempty', async () => {
    render(<RoutingPanel />)
    const input = await screen.findByRole('textbox', { name: 'report_judgement_provider' })
    fireEvent.change(input, { target: { value: '' } })
    expect(within(input.closest('tr')!).getByRole('button', { name: 'Save' })).toBeDisabled()
  })
})

describe('conflicting field edits', () => {
  type Value = string | number | boolean
  function renderField(initial: Value, current: Value) {
    const updateField = vi
      .fn<UpdateField>()
      .mockRejectedValueOnce(
        new ApiError('Conflict', 409, {
          code: 'DYNAMIC_CONFIG_CONFLICT',
          current: { setting: current },
        }),
      )
      .mockResolvedValue(undefined)
    const row = (value: Value) => (
      <table>
        <tbody>
          <DynamicConfigFieldRow
            field={{
              name: 'setting',
              value,
              default_value: value,
              description: 'Setting',
              type:
                typeof value === 'number'
                  ? 'number'
                  : typeof value === 'string'
                    ? 'string'
                    : 'boolean',
              integer: true,
              min_value: 0,
              max_value: 100,
            }}
            allowEmptyString={false}
            isFeatureFlags={false}
            canUpdate
            localOverrides={{}}
            refreshLocalOverrides={vi.fn<() => void>()}
            saving={false}
            updateField={updateField}
          />
        </tbody>
      </table>
    )
    const { rerender } = render(row(initial))
    return { update: updateField, reload: (value: Value) => rerender(row(value)) }
  }

  it('shows a conflict arriving after another save replaced the field', async () => {
    const { update, reload } = renderField('old', 'stored')
    const pending = Promise.withResolvers<never>()
    update.mockReset().mockReturnValueOnce(pending.promise)
    const input = screen.getByRole('textbox')
    fireEvent.change(input, { target: { value: 'draft' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    reload('old')
    pending.reject(
      new ApiError('Conflict', 409, {
        code: 'DYNAMIC_CONFIG_CONFLICT',
        current: { setting: 'stored' },
      }),
    )
    expect(await screen.findByRole('alert')).toHaveTextContent('stored')
    expect(input).toHaveValue('draft')
  })

  it('shows related values returned with a conflict', async () => {
    const { update } = renderField(10, 10)
    update.mockReset().mockRejectedValueOnce(
      new ApiError('Conflict', 409, {
        code: 'DYNAMIC_CONFIG_CONFLICT',
        current: { setting: 10, limit: 0 },
      }),
    )
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '25' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('limit: 0')
  })

  it('shows a zero baseline and keeps a valid number for retry', async () => {
    const { update } = renderField(10, 0)
    const input = screen.getByRole('textbox', { name: 'setting' })
    const save = screen.getByRole('button', { name: 'Save' })
    for (const value of ['', '1.5', '-1', '101', 'abc']) {
      fireEvent.change(input, { target: { value } })
      expect(save).toBeDisabled()
    }
    fireEvent.change(input, { target: { value: '25' } })
    fireEvent.click(save)
    expect(await screen.findByRole('alert')).toHaveTextContent('current value is 0')
    expect(input).toHaveValue('25')
    fireEvent.click(save)
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull())
    expect(update).toHaveBeenLastCalledWith('setting', 25, 0)
  })

  it('shows a stored false switch and compares it on the next toggle', async () => {
    const { update } = renderField(true, false)
    const toggle = screen.getByRole('switch', { name: 'setting' })
    fireEvent.click(toggle)
    expect(await screen.findByRole('alert')).toHaveTextContent('current value is false')
    expect(toggle).not.toBeChecked()
    fireEvent.click(toggle)
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull())
    expect(update).toHaveBeenLastCalledWith('setting', true, false)
  })

  it.each([true, false])('replaces the switch conflict snapshot on reload to %s', async loaded => {
    const { reload, update } = renderField(false, true)
    const toggle = screen.getByRole('switch', { name: 'setting' })
    fireEvent.click(toggle)
    expect(await screen.findByRole('alert')).toHaveTextContent('current value is true')
    reload(loaded)
    expect(screen.queryByRole('alert')).toBeNull()
    expect(toggle).toHaveAttribute('aria-checked', String(loaded))
    fireEvent.click(toggle)
    await waitFor(() => expect(update).toHaveBeenLastCalledWith('setting', !loaded, loaded))
  })

  it.each([
    [10, 20, 25, 30],
    [10, 20, 25, 20],
    [10, 20, 25, 10],
    ['old', 'stored', 'draft', 'fresh'],
    ['old', 'stored', 'draft', 'stored'],
    ['old', 'stored', 'draft', 'old'],
  ] as const)(
    'retains %s edits after conflict with %s and retries %s against visible %s',
    async (initial, current, draft, loaded) => {
      const { reload, update } = renderField(initial, current)
      const input = screen.getByRole('textbox')
      const save = screen.getByRole('button', { name: 'Save' })
      fireEvent.change(input, { target: { value: String(draft) } })
      fireEvent.click(save)
      expect(await screen.findByRole('alert')).toHaveTextContent('or a related setting')
      reload(loaded)
      expect(screen.queryByRole('alert')).toBeNull()
      expect(input).toHaveValue(String(draft))
      expect(screen.getByText(`Stored value: ${JSON.stringify(loaded)}`)).toBeVisible()
      fireEvent.click(save)
      await waitFor(() => expect(update).toHaveBeenLastCalledWith('setting', draft, loaded))
    },
  )

  it.each([
    [10, 20, 25, 30],
    ['old', 'fresh', 'draft', 'new'],
  ] as const)(
    'shows %s reloaded to %s before editing and keeps %s when another save loads %s',
    async (initial, first, draft, second) => {
      const { reload, update } = renderField(initial, first)
      const input = screen.getByRole('textbox')
      reload(first)
      expect(input).toHaveValue(String(first))
      fireEvent.change(input, { target: { value: String(draft) } })
      reload(second)
      expect(input).toHaveValue(String(draft))
      expect(screen.getByText(`Stored value: ${JSON.stringify(second)}`)).toBeVisible()
      fireEvent.click(screen.getByRole('button', { name: 'Save' }))
      await waitFor(() => expect(update).toHaveBeenCalledWith('setting', draft, second))
    },
  )
})
