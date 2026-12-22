'use client'

import { useFieldEdit, type UpdateField } from './use-field-edit'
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
import type { DynamicConfigField } from '@/lib/api/client/dynamic-config'
import { useTranslations } from '@/lib/i18n/use-translations'

interface DynamicConfigFieldRowProps {
  field: DynamicConfigField
  allowEmptyString: boolean
  isFeatureFlags: boolean
  canUpdate: boolean
  localOverrides: Record<string, boolean>
  refreshLocalOverrides: () => void
  saving: boolean
  updateField: UpdateField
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
  const { baseline, current, historyMissing, showBaseline, displayValue, dirty, save, setDraft } =
    useFieldEdit(field, updateField)
  const parsedNumber = field.type === 'number' ? parseNumberDraft(field, displayValue) : undefined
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
                  !dirty ||
                  (!displayValue.trim() && !(allowEmptyString && displayValue === '')) ||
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
                disabled={!dirty || parsedNumber === undefined || saving}
                onClick={() => parsedNumber !== undefined && save(parsedNumber)}
                data-pw='dynamic-config-save-field'
              >
                {t('extracted.dynamicConfig.fieldRow.save_1509f561')}
              </Button>
            )}
          </div>
        )}
        {showBaseline && (
          <p className='mt-2 break-words text-sm'>
            {t('extracted.dynamicConfig.fieldRow.storedValue', { value: JSON.stringify(baseline) })}
          </p>
        )}
        {historyMissing && (
          <p
            role='alert'
            className='mt-2 break-words text-sm'
          >
            {t('extracted.dynamicConfig.fieldRow.historyMissing')}
          </p>
        )}
        {current !== undefined && (
          <p
            role='alert'
            className='mt-2 break-words text-sm'
          >
            {t('extracted.dynamicConfig.fieldRow.conflict', { value: JSON.stringify(current) })}
          </p>
        )}
      </td>
      {isFeatureFlags && canUpdate && (
        <LocalOverrideCell
          field={field}
          localOverrides={localOverrides}
          refreshLocalOverrides={refreshLocalOverrides}
        />
      )}
    </tr>
  )
}

function parseNumberDraft(field: DynamicConfigField, displayValue: string) {
  const parsedNumber = Number(displayValue)
  const numberValid =
    displayValue.trim() !== '' &&
    Number.isFinite(parsedNumber) &&
    (!field.integer || Number.isInteger(parsedNumber)) &&
    (field.min_value === undefined || parsedNumber >= field.min_value) &&
    (field.max_value === undefined || parsedNumber <= field.max_value)
  return numberValid ? parsedNumber : undefined
}

function LocalOverrideCell({
  field,
  localOverrides,
  refreshLocalOverrides,
}: Pick<DynamicConfigFieldRowProps, 'field' | 'localOverrides' | 'refreshLocalOverrides'>) {
  const t = useTranslations()
  const localOverride =
    field.name in localOverrides ? (localOverrides[field.name] ? 'enabled' : 'disabled') : 'none'
  return (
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
          <SelectValue placeholder={t('extracted.dynamicConfig.fieldRow.noOverride_e30b60bf')} />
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
  )
}
