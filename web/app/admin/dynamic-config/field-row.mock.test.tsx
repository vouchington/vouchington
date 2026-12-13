import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { updateDynamicConfigNamespace } from '@/lib/api/client/dynamic-config'
import { useDynamicConfigState } from './dynamic-config-state'
import { DynamicConfigNamespacePanel } from './namespace-panel'

vi.mock(import('@/lib/api/client/dynamic-config'), () => {
  const config = {
    story_post_model_class: 'openai/luna',
    story_post_model_version: '6',
    report_judgement_provider: 'anthropic',
  }
  const namespace = {
    namespace: 'ai-model-routing',
    label: 'AI Model Routing',
    description: 'Routing',
    field_count: 3,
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
  it.each([
    ['story_post_model_version', { story_post_model_version: '' }],
    ['story_post_model_class', { story_post_model_class: '', story_post_model_version: '' }],
  ] as const)('clears %s in one save', async (field, patch) => {
    render(<RoutingPanel />)
    const input = await screen.findByRole('textbox', { name: field })
    fireEvent.change(input, { target: { value: '' } })
    fireEvent.click(within(input.closest('tr')!).getByRole('button', { name: 'Save' }))
    await waitFor(() =>
      expect(updateDynamicConfigNamespace).toHaveBeenCalledWith('ai-model-routing', patch),
    )
  })

  it('submits the displayed class with a new pin', async () => {
    render(<RoutingPanel />)
    const input = await screen.findByRole('textbox', { name: 'story_post_model_version' })
    fireEvent.change(input, { target: { value: '7' } })
    fireEvent.click(within(input.closest('tr')!).getByRole('button', { name: 'Save' }))
    await waitFor(() =>
      expect(updateDynamicConfigNamespace).toHaveBeenCalledWith('ai-model-routing', {
        story_post_model_class: 'openai/luna',
        story_post_model_version: '7',
      }),
    )
  })

  it('blocks saving a pin while the class reset is pending', async () => {
    render(<RoutingPanel />)
    const family = await screen.findByRole('textbox', { name: 'story_post_model_class' })
    const version = screen.getByRole('textbox', { name: 'story_post_model_version' })
    fireEvent.change(version, { target: { value: '' } })
    const saveVersion = within(version.closest('tr')!).getByRole('button', { name: 'Save' })
    expect(saveVersion).toBeEnabled()
    fireEvent.change(family, { target: { value: '' } })
    fireEvent.click(within(family.closest('tr')!).getByRole('button', { name: 'Save' }))
    expect(saveVersion).toBeDisabled()
    await waitFor(() => expect(saveVersion).toBeEnabled())
  })

  it('keeps a required provider nonempty', async () => {
    render(<RoutingPanel />)
    const input = await screen.findByRole('textbox', { name: 'report_judgement_provider' })
    fireEvent.change(input, { target: { value: '' } })
    expect(within(input.closest('tr')!).getByRole('button', { name: 'Save' })).toBeDisabled()
  })
})
