'use client'

import { useState } from 'react'
import { conflictValue } from './conflict'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { removeFeatureFlagOverride, setFeatureFlagOverride } from '@/lib/feature-flags/cookies'
import type { DynamicConfigField, DynamicConfigFieldValue } from '@/lib/api/client/dynamic-config'
import { useTranslations } from '@/lib/i18n/use-translations'

interface DynamicConfigFieldRowProps {
  field: DynamicConfigField
  allowEmptyString: boolean
  isFeatureFlags: boolean
  canUpdate: boolean
  localOverrides: Record<string, boolean>
  refreshLocalOverrides: () => void
  saving: boolean
  updateField: (
    field: string,
    value: DynamicConfigFieldValue,
    expected: DynamicConfigFieldValue,
  ) => Promise<void>
}

export function DynamicConfigFieldRow({
  field,
  allowEmptyString,
  isFeatureFlags,
  canUpdate,
  localOverrides,
  refreshLocalOverrides,
  saving,
  updateField,
}: DynamicConfigFieldRowProps) {
  const t = useTranslations()
  const [edit, setEdit] = useState<{ draft: string; expected: DynamicConfigFieldValue }>()
  const [current, setCurrent] = useState<DynamicConfigFieldValue>()
  const baseline = current ?? edit?.expected ?? field.value
  const draft = edit?.draft
  function setDraft(value: string) {
    setEdit({ draft: value, expected: baseline })
  }
  const displayValue = draft ?? String(baseline)
  const parsedNumber = Number(displayValue)
  const numberValid =
    displayValue.trim() !== '' &&
    Number.isFinite(parsedNumber) &&
    (!field.integer || Number.isInteger(parsedNumber)) &&
    (field.min_value === undefined || parsedNumber >= field.min_value) &&
    (field.max_value === undefined || parsedNumber <= field.max_value)
  const numberDirty = draft !== undefined && draft !== String(baseline)
  const localOverride =
    field.name in localOverrides ? (localOverrides[field.name] ? 'enabled' : 'disabled') : 'none'
  async function save(value: DynamicConfigFieldValue) {
    try {
      await updateField(field.name, value, baseline)
      setEdit(undefined)
      setCurrent(undefined)
    } catch (err) {
      // Leave the draft in place. A retry compares against the value shown below.
      const stored = conflictValue(err, field.name)
      if (stored !== undefined) setCurrent(stored)
    }
  }

  return (
    <tr>
      <td className='px-4 py-3 align-top'>
        <Label className='break-all font-mono text-sm'>{field.name}</Label>
        <p className='mt-1 break-words text-xs text-muted-foreground'>{field.description}</p>
      </td>
      <td className='px-4 py-3 align-top'>
        {field.type === 'boolean' ? (
          <Switch
            checked={Boolean(baseline)}
            onCheckedChange={value => save(value)}
            disabled={!canUpdate || saving}
            aria-label={field.name}
            data-pw='dynamic-config-boolean-field'
          />
        ) : field.type === 'string' ? (
          <div className='flex min-w-0 flex-wrap items-center gap-2'>
            <Input
              className='w-full min-w-32 max-w-48 font-mono text-sm sm:w-48'
              value={displayValue}
              onChange={event => setDraft(event.target.value)}
              disabled={!canUpdate || saving}
              aria-label={field.name}
              data-pw='dynamic-config-string-field'
            />
            {canUpdate && (
              <Button
                size='sm'
                disabled={
                  draft === undefined ||
                  draft === String(baseline) ||
                  (!draft.trim() && !(allowEmptyString && draft === '')) ||
                  saving
                }
                onClick={() => save(displayValue)}
                data-pw='dynamic-config-string-save-field'
              >
                {t('extracted.dynamicConfig.fieldRow.save_1509f561')}
              </Button>
            )}
          </div>
        ) : (
          <div className='flex min-w-0 flex-wrap items-center gap-2'>
            <Input
              className='w-full min-w-24 max-w-36 font-mono text-sm sm:w-36'
              value={displayValue}
              inputMode={field.integer ? 'numeric' : 'decimal'}
              onChange={event => setDraft(event.target.value)}
              disabled={!canUpdate || saving}
              aria-label={field.name}
              data-pw='dynamic-config-number-field'
            />
            {canUpdate && (
              <Button
                size='sm'
                disabled={!numberDirty || !numberValid || saving}
                onClick={() => save(parsedNumber)}
                data-pw='dynamic-config-save-field'
              >
                {t('extracted.dynamicConfig.fieldRow.save_1509f561')}
              </Button>
            )}
          </div>
        )}
        {current !== undefined && (
          <p
            role='alert'
            className='mt-2 break-words text-sm'
          >
            {t('admin.dynamicConfig.conflict', { value: JSON.stringify(current) })}
          </p>
        )}
      </td>
      {isFeatureFlags && canUpdate && (
        <td className='px-4 py-3 align-top'>
          <Select
            value={localOverride}
            onValueChange={value => {
              if (value === 'none') removeFeatureFlagOverride(field.name)
              else setFeatureFlagOverride(field.name, value === 'enabled')
              refreshLocalOverrides()
            }}
          >
            <SelectTrigger
              className='w-full min-w-32 max-w-40 sm:w-40'
              aria-label={t('extracted.dynamicConfig.fieldRow.localOverrideForFieldname_053ef4ec', {
                fieldName: field.name,
              })}
              data-pw='dynamic-config-feature-override'
            >
              <SelectValue
                placeholder={t('extracted.dynamicConfig.fieldRow.noOverride_e30b60bf')}
              />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value='none'>
                {t('extracted.dynamicConfig.fieldRow.noOverride_e30b60bf')}
              </SelectItem>
              <SelectItem value='enabled'>
                {t('extracted.dynamicConfig.fieldRow.enabled_92c1cdfd')}
              </SelectItem>
              <SelectItem value='disabled'>
                {t('extracted.dynamicConfig.fieldRow.disabled_75081b59')}
              </SelectItem>
            </SelectContent>
          </Select>
        </td>
      )}
    </tr>
  )
}
