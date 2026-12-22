import { ApiError } from '@vouchington/api-client'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { updateDynamicConfigNamespace } from '@/lib/api/client/dynamic-config'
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
    fetchDynamicConfigNamespace: async () => ({ namespace }),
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

  it('keeps a required provider nonempty', async () => {
    render(<RoutingPanel />)
    const input = await screen.findByRole('textbox', { name: 'report_judgement_provider' })
    fireEvent.change(input, { target: { value: '' } })
    expect(within(input.closest('tr')!).getByRole('button', { name: 'Save' })).toBeDisabled()
  })
})

describe('conflicting field edits', () => {
  function renderField(value: number | boolean, current: number | boolean) {
    const updateField = vi
      .fn<UpdateField>()
      .mockRejectedValueOnce(
        new ApiError('Conflict', 409, {
          code: 'DYNAMIC_CONFIG_CONFLICT',
          current: { setting: current },
        }),
      )
      .mockResolvedValue(undefined)
    render(
      <table>
        <tbody>
          <DynamicConfigFieldRow
            field={{
              name: 'setting',
              value,
              default_value: value,
              description: 'Setting',
              type: typeof value === 'number' ? 'number' : 'boolean',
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
      </table>,
    )
    return updateField
  }

  it('shows a zero baseline and keeps a valid number for retry', async () => {
    const update = renderField(10, 0)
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
    const update = renderField(true, false)
    const toggle = screen.getByRole('switch', { name: 'setting' })
    fireEvent.click(toggle)
    expect(await screen.findByRole('alert')).toHaveTextContent('current value is false')
    expect(toggle).not.toBeChecked()
    fireEvent.click(toggle)
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull())
    expect(update).toHaveBeenLastCalledWith('setting', true, false)
  })
})
