'use client'

import type { UpdateField } from './use-field-edit'

import { TableScrollRegion } from '@/components/ui/table-scroll-region'
import { useSyncExternalStore } from 'react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import {
  clearAllFeatureFlagOverrides,
  getFeatureFlagServerSnapshot,
  getFeatureFlagSnapshot,
} from '@/lib/feature-flags/cookies'
import type {
  DynamicConfigHistoryEntry,
  DynamicConfigNamespace,
} from '@/lib/api/client/dynamic-config'
import { DynamicConfigFieldRow } from './field-row'
import { DynamicConfigHistory } from './history'
import { useTranslations } from '@/lib/i18n/use-translations'

interface DynamicConfigNamespacePanelProps {
  details: DynamicConfigNamespace | null
  history: DynamicConfigHistoryEntry[]
  loading: boolean
  savingFields: Record<string, boolean>
  updateField: UpdateField
}

export function DynamicConfigNamespacePanel({
  details,
  history,
  loading,
  savingFields,
  updateField,
}: DynamicConfigNamespacePanelProps) {
  const t = useTranslations()
  const localOverrides = useSyncExternalStore(
    subscribeFeatureFlagOverrideChanges,
    getFeatureFlagSnapshot,
    getFeatureFlagServerSnapshot,
  )

  if (loading && !details)
    return (
      <p className='min-w-0 text-muted-foreground'>
        {t('extracted.dynamicConfig.namespacePanel.loadingDynamicConfig_1317bc9a')}
      </p>
    )
  if (!details)
    return (
      <p className='min-w-0 text-muted-foreground'>
        {t('extracted.dynamicConfig.namespacePanel.selectANamespace_fd82d27b')}
      </p>
    )

  const savingRoute =
    details.namespace === 'ai-model-routing' &&
    Object.entries(savingFields).some(
      ([key, saving]) => saving && key.startsWith('ai-model-routing.'),
    )
  const canUpdate = details.can_update
  const refreshLocalOverrides = () => {
    window.dispatchEvent(new Event('feature-flag-overrides-updated'))
  }

  return (
    <div className='min-w-0 space-y-6'>
      <Card
        className='min-w-0'
        data-pw='dynamic-config-namespace-panel'
      >
        <CardHeader>
          <div className='flex flex-wrap items-center gap-3'>
            <CardTitle
              className='break-words'
              data-pw='dynamic-config-namespace-title'
            >
              {details.label}
            </CardTitle>
            {!canUpdate && (
              <span className='rounded border px-2 py-0.5 text-xs text-muted-foreground'>
                {t('extracted.dynamicConfig.namespacePanel.readOnly_8ac76735')}
              </span>
            )}
          </div>
          <p className='break-all font-mono text-sm text-muted-foreground'>{details.namespace}</p>
          <p className='break-words text-sm text-muted-foreground'>{details.description}</p>
        </CardHeader>
        <CardContent className='p-0'>
          <TableScrollRegion
            aria-label={details.label}
            className='w-full max-w-full'
          >
            <table
              className='w-full'
              data-pw='dynamic-config-fields-table'
            >
              <thead className='border-b bg-muted/50'>
                <tr>
                  <th className='px-4 py-3 text-left text-sm font-medium'>
                    {t('extracted.dynamicConfig.namespacePanel.field_f45fc1df')}
                  </th>
                  <th className='px-4 py-3 text-left text-sm font-medium'>
                    {t('extracted.dynamicConfig.namespacePanel.value_8e37953d')}
                  </th>
                  {details.namespace === 'feature-flags' && canUpdate && (
                    <th className='px-4 py-3 text-left text-sm font-medium'>
                      {t('extracted.dynamicConfig.namespacePanel.localOverride_2b0dad19')}
                    </th>
                  )}
                </tr>
              </thead>
              <tbody className='divide-y'>
                {details.fields.map(field => (
                  <DynamicConfigFieldRow
                    key={`${details.namespace}:${field.name}`}
                    field={field}
                    allowEmptyString={
                      details.namespace === 'ai-model-routing' && field.default_value === ''
                    }
                    isFeatureFlags={details.namespace === 'feature-flags'}
                    canUpdate={
                      canUpdate &&
                      !(
                        details.namespace === 'copyright' &&
                        field.name === 'automaticProvisionalWithholdingSince'
                      )
                    }
                    localOverrides={localOverrides}
                    refreshLocalOverrides={refreshLocalOverrides}
                    saving={
                      savingRoute || Boolean(savingFields[`${details.namespace}.${field.name}`])
                    }
                    updateField={updateField}
                  />
                ))}
              </tbody>
            </table>
          </TableScrollRegion>
          {details.namespace === 'feature-flags' && canUpdate && (
            <div className='mt-4'>
              <Button
                variant='outline'
                onClick={() => {
                  clearAllFeatureFlagOverrides()
                  refreshLocalOverrides()
                }}
                disabled={Object.keys(localOverrides).length === 0}
                data-pw='dynamic-config-clear-feature-overrides'
              >
                {t('extracted.dynamicConfig.namespacePanel.clearLocalOverrides_1d2130cf')}
              </Button>
            </div>
          )}
        </CardContent>
      </Card>
      <DynamicConfigHistory history={history} />
    </div>
  )
}

function subscribeFeatureFlagOverrideChanges(callback: () => void) {
  window.addEventListener('feature-flag-overrides-updated', callback)
  return () => window.removeEventListener('feature-flag-overrides-updated', callback)
}
