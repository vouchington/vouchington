'use client'

import { API_KEY_LABEL_MAX_LENGTH } from '@ts-shared/utils/validation-core'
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
import { useTranslations } from '@/lib/i18n/use-translations'
import { ChoiceRadioGroup } from './choice-radio-group'
import { ScopePicker } from './scope-picker'
import { scopeAudienceLabelKey } from './scope-audience-label'
import type { ApiKeyScopeSelection } from './use-api-key-scope-selection'

interface CreateApiKeyFormProps {
  isAdministrator: boolean
  lifetimeDays: 30 | 90 | 365 | null
  setLifetimeDays: (days: 30 | 90 | 365 | null) => void
  label: string
  selection: ApiKeyScopeSelection
  submitting: boolean
  onCancel: () => void
  onCreate: () => void
  setLabel: (label: string) => void
}

export function CreateApiKeyForm({
  label,
  isAdministrator,
  lifetimeDays,
  setLifetimeDays,
  selection,
  submitting,
  onCancel,
  onCreate,
  setLabel,
}: CreateApiKeyFormProps) {
  const t = useTranslations()
  const canCreate = label.trim() !== '' && selection.permissions.length > 0
  return (
    <form
      className='space-y-3 rounded-md border p-4'
      onSubmit={event => {
        event.preventDefault()
        onCreate()
      }}
    >
      <p className='text-sm font-medium'>
        {t('extracted.apiKeysManager.createApiKeyForm.createApiKey_950dd00f')}
      </p>
      <fieldset
        disabled={submitting}
        className='min-w-0 space-y-3'
      >
        <ChoiceRadioGroup
          idPrefix='api-key-type'
          legend={t('extracted.apiKeysManager.createApiKeyForm.keyType_7e21c8f4')}
          options={[
            {
              value: 'rss',
              label: t('extracted.apiKeysManager.createApiKeyForm.rssFeed_8058db69'),
              dataPw: 'api-keys-create-type-rss',
            },
            {
              value: 'mcp',
              label: t('extracted.apiKeysManager.createApiKeyForm.mcpServer_d938c816'),
              dataPw: 'api-keys-create-type-mcp',
            },
          ]}
          value={selection.keyType}
          onChange={selection.handleKeyTypeChange}
        />
        {selection.keyType === 'mcp' && (
          <div className='space-y-3'>
            <div className='space-y-1'>
              <Label htmlFor='api-key-audience'>{t('settings.apiKeys.audience.server')}</Label>
              <Select
                value={selection.audience ?? ''}
                disabled={submitting}
                onValueChange={value =>
                  selection.handleAudienceChange(value as typeof selection.audience & string)
                }
              >
                <SelectTrigger
                  id='api-key-audience'
                  data-pw='api-keys-create-audience-select'
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {selection.audiences.map(audience => (
                    <SelectItem
                      key={audience}
                      value={audience}
                    >
                      {t(scopeAudienceLabelKey(audience))}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <ScopePicker
              idPrefix='api-key'
              groups={selection.groups}
              selected={selection.mcpScopes}
              onToggle={selection.handleScopeToggle}
            />
          </div>
        )}
        <div className='space-y-1'>
          <Label htmlFor='api-key-label'>
            {t('extracted.apiKeysManager.createApiKeyForm.label_0e66373f')}
          </Label>
          <Input
            id='api-key-label'
            maxLength={API_KEY_LABEL_MAX_LENGTH}
            value={label}
            onChange={e => setLabel(e.target.value)}
            placeholder={
              selection.keyType === 'rss'
                ? t('extracted.apiKeysManager.createApiKeyForm.eGMyRssReader_2505383d')
                : t('settings.apiKeys.labelExample.mcp')
            }
            data-pw='api-keys-create-label-input'
          />
        </div>
        <ChoiceRadioGroup
          idPrefix='api-key-lifetime'
          legend={t('settings.apiKeys.expiry')}
          value={lifetimeDays === null ? 'none' : String(lifetimeDays)}
          onChange={value =>
            setLifetimeDays(value === 'none' ? null : (Number(value) as 30 | 90 | 365))
          }
          options={[
            { value: '30', label: t('settings.apiKeys.days30'), dataPw: 'api-keys-lifetime-30' },
            { value: '90', label: t('settings.apiKeys.days90'), dataPw: 'api-keys-lifetime-90' },
            ...(!isAdministrator
              ? [
                  {
                    value: '365',
                    label: t('settings.apiKeys.year1'),
                    dataPw: 'api-keys-lifetime-365',
                  },
                  {
                    value: 'none',
                    label: t('settings.apiKeys.noExpiry'),
                    dataPw: 'api-keys-lifetime-none',
                  },
                ]
              : []),
          ]}
        />
      </fieldset>
      <div className='flex gap-2'>
        <Button
          type='submit'
          size='sm'
          loading={submitting}
          disabled={submitting || !canCreate}
          data-pw='api-keys-create-confirm-button'
        >
          {t('extracted.apiKeysManager.createApiKeyForm.create_4759498a')}
        </Button>
        <Button
          type='button'
          size='sm'
          variant='outline'
          disabled={submitting}
          onClick={onCancel}
          data-pw='api-keys-create-cancel-button'
        >
          {t('extracted.apiKeysManager.createApiKeyForm.cancel_19766ed6')}
        </Button>
      </div>
    </form>
  )
}
