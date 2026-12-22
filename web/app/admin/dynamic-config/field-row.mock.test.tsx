import { ApiError } from '@vouchington/api-client'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { updateDynamicConfigNamespace } from '@/lib/api/client/dynamic-config'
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
