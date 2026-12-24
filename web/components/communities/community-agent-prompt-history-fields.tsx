'use client'

import { useTranslations } from '@/lib/i18n/use-translations'
import { useUiLocale } from '@/lib/i18n/ui-locale-context'
import { formatUtcDateTime } from '@ts-shared/utils/format'
import {
  communityAutomodActionLabel,
  isCommunityAutomodActionSetting,
} from './community-automod-action-options'

const FIELD_LABELS = {
  prompt: 'moderation.ruleHistory.prompt',
  automod_action: 'moderation.ruleHistory.action',
  is_slot_allocated: 'moderation.ruleHistory.active',
  activated_at: 'moderation.ruleHistory.turnedOn',
  deactivated_at: 'moderation.ruleHistory.turnedOff',
  deleted_at: 'moderation.ruleHistory.deletedAt',
} as const

const DATE_FIELDS = new Set(['activated_at', 'deactivated_at', 'deleted_at'])

// A rule's stored model is not the model that checks it (the community classifier is), so it is left out.
const HIDDEN_FIELDS = new Set(['model_name', 'model_provider'])

function shownFields<T>(fields: Record<string, T>): Array<[string, T]> {
  return Object.entries(fields).filter(([field]) => !HIDDEN_FIELDS.has(field))
}

function useFieldLabel(): (field: string) => string {
  const t = useTranslations()
  return field =>
    Object.hasOwn(FIELD_LABELS, field) ? t(FIELD_LABELS[field as keyof typeof FIELD_LABELS]) : field
}

function useFieldValue(): (field: string, value: unknown) => string {
  const t = useTranslations()
  const uiLocale = useUiLocale()
  return (field, value) => {
    if (value === null || value === undefined || value === '') {
      return t('moderation.ruleHistory.empty')
    }
    if (typeof value === 'boolean') {
      return value ? t('moderation.ruleHistory.yes') : t('moderation.ruleHistory.no')
    }
    const text = typeof value === 'string' ? value : JSON.stringify(value)
    if (field === 'automod_action' && isCommunityAutomodActionSetting(text)) {
      return communityAutomodActionLabel(text, t)
    }
    return DATE_FIELDS.has(field) ? formatUtcDateTime(text, uiLocale) : text
  }
}

export function FieldsTable({ fields, label }: { fields: Record<string, unknown>; label: string }) {
  const fieldLabel = useFieldLabel()
  const fieldValue = useFieldValue()
  const entries = shownFields(fields)
  if (entries.length === 0) return null
  return (
    <dl className='grid gap-1'>
      <dt className='text-xs font-medium text-muted-foreground'>{label}</dt>
      {entries.map(([field, value]) => (
        <div
          key={field}
          className='grid gap-1 text-sm md:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]'
        >
          <span className='text-muted-foreground'>{fieldLabel(field)}</span>
          <span className='font-mono'>{fieldValue(field, value)}</span>
        </div>
      ))}
    </dl>
  )
}

export function ChangedFieldsTable({
  changedFields,
}: {
  changedFields: Record<string, { previous: unknown; next: unknown }>
}) {
  const fieldLabel = useFieldLabel()
  const fieldValue = useFieldValue()
  return (
    <dl className='grid gap-2'>
      {shownFields(changedFields).map(([field, change]) => (
        <div
          key={field}
          className='grid gap-1 text-sm md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)]'
        >
          <dt className='text-muted-foreground'>{fieldLabel(field)}</dt>
          <dd className='font-mono'>{fieldValue(field, change.previous)}</dd>
          <dd className='font-mono'>{fieldValue(field, change.next)}</dd>
        </div>
      ))}
    </dl>
  )
}
