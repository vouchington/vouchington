import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { DynamicConfigFieldValue } from '@/lib/api/client/dynamic-config'
import { DynamicConfigNamespacePanel } from '../namespace-panel'

type UpdateField = (field: string, value: DynamicConfigFieldValue) => Promise<void>

const cookieMocks = vi.hoisted(() => ({
  emptyFeatureFlags: {},
  clearAllFeatureFlagOverrides: vi.fn<VitestLooseMock>(),
  getFeatureFlagServerSnapshot: vi.fn<VitestLooseMock>(() => cookieMocks.emptyFeatureFlags),
  getFeatureFlagSnapshot: vi.fn<VitestLooseMock>(() => cookieMocks.emptyFeatureFlags),
  removeFeatureFlagOverride: vi.fn<VitestLooseMock>(),
  setFeatureFlagOverride: vi.fn<VitestLooseMock>(),
}))

vi.mock(import('@/lib/feature-flags/cookies'), () => cookieMocks)

describe('DynamicConfigNamespacePanel', () => {
  it('shows current field values and the previous and next history values', () => {
    const { container } = render(
      <DynamicConfigNamespacePanel
        details={{
          namespace: 'feature-flags',
          label: 'Feature Flags',
          description: 'Runtime feature toggles',
          field_count: 3,
          can_view: true,
          can_update: true,
          config: {
            memberships: false,
            rollout_percent: 10,
            automaticProvisionalWithholdingSince: '2026-10-23T08:30:00.000Z',
          },
          fields: [
            {
              name: 'memberships',
              type: 'boolean',
              value: false,
              default_value: false,
              description: 'Memberships checkout',
            },
            {
              name: 'rollout_percent',
              type: 'number',
              value: 10,
              default_value: 0,
              description: 'Rollout percent',
              min_value: 0,
              max_value: 100,
              integer: true,
            },
            {
              name: 'automaticProvisionalWithholdingSince',
              type: 'string',
              value: '2026-10-23T08:30:00.000Z',
              default_value: '',
              description: 'Timestamp controlling provisional withholding',
            },
          ],
        }}
        history={[
          {
            id: 'hist-1',
            namespace: 'feature-flags',
            changed_by: { id: 'user-1', username: 'admin' },
            previous_fields: { automaticProvisionalWithholdingSince: '2026-10-22T08:30:00.000Z' },
            next_fields: { automaticProvisionalWithholdingSince: '2026-10-23T08:30:00.000Z' },
            changed_fields: {
              automaticProvisionalWithholdingSince: {
                previous: '2026-10-22T08:30:00.000Z',
                next: '2026-10-23T08:30:00.000Z',
              },
            },
            created_at: '2026-10-23T08:30:00.000Z',
          },
        ]}
        loading={false}
        savingFields={{}}
        updateField={vi.fn<UpdateField>()}
      />,
    )

    const stringInput = screen.getByRole('textbox', {
      name: 'automaticProvisionalWithholdingSince',
    })
    expect(stringInput).toHaveValue('2026-10-23T08:30:00.000Z')
    expect(screen.getByRole('textbox', { name: 'rollout_percent' })).toHaveValue('10')
    const history = container.querySelector('[data-pw="dynamic-config-history-entry"]')
    expect(history).toHaveTextContent('automaticProvisionalWithholdingSince')
    expect(history).toHaveTextContent('2026-10-22T08:30:00.000Z')
    expect(history).toHaveTextContent('2026-10-23T08:30:00.000Z')
  })
})
