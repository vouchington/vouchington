import type { EmailPreferences, EmailPreferenceUpdate } from '@/lib/api/client/email-preferences'
import type {
  NotificationSettingsField,
  NotificationSettingsState,
} from './notification-settings-types'

const DEFAULT_MODERATION_EMAIL_TIMEZONE = 'America/Los_Angeles'
const TIME_ZONES = getTimeZones()

export function toNotificationSettings(preferences: EmailPreferences): NotificationSettingsState {
  return {
    ...preferences,
    moderation_email_timezone:
      preferences.moderation_email_timezone ?? DEFAULT_MODERATION_EMAIL_TIMEZONE,
  }
}

export function getTimeZoneOptions(selectedTimeZone: string): string[] {
  if (!hasSavedTimeZone(selectedTimeZone)) return TIME_ZONES
  return [...new Set([...TIME_ZONES, selectedTimeZone])].toSorted()
}

export function isSupportedTimeZone(timeZone: string | undefined): timeZone is string {
  if (timeZone === undefined) return false
  try {
    Intl.DateTimeFormat('en-US', { timeZone }).format()
    return true
  } catch {
    return false
  }
}

export function hasSavedTimeZone(timeZone: string | null): boolean {
  return typeof timeZone === 'string' && timeZone.length > 0
}

export function settingsValueEquals(
  previousValue: NotificationSettingsState[NotificationSettingsField],
  value: NotificationSettingsState[NotificationSettingsField],
): boolean {
  return (
    (Array.isArray(previousValue) &&
      Array.isArray(value) &&
      previousValue.length === value.length &&
      previousValue.every((item, index) => item === value[index])) ||
    Object.is(previousValue, value)
  )
}

function getTimeZones(): string[] {
  const supported = Intl.supportedValuesOf?.('timeZone') ?? []
  return [...new Set([...supported, DEFAULT_MODERATION_EMAIL_TIMEZONE, 'UTC'])].toSorted()
}

export function notificationFieldsToApply(
  loaded: NotificationSettingsState,
  dirty: ReadonlySet<NotificationSettingsField>,
  shouldApply: (field: NotificationSettingsField) => boolean,
) {
  const saved: Partial<NotificationSettingsState> = {}
  const rendered: Partial<NotificationSettingsState> = {}
  for (const field of Object.keys(loaded) as NotificationSettingsField[]) {
    if (!shouldApply(field)) continue
    const update = { [field]: loaded[field] }
    Object.assign(saved, update)
    if (!dirty.has(field)) Object.assign(rendered, update)
  }
  return [saved, rendered] as const
}

export function initialFieldGenerations(initialSettings: NotificationSettingsState) {
  return Object.fromEntries(Object.keys(initialSettings).map(field => [field, 0])) as Record<
    NotificationSettingsField,
    number
  >
}

export function toggleDay(selectedDays: number[], day: number, checked: boolean) {
  return checked
    ? [...new Set([...selectedDays, day])].toSorted((a, b) => a - b)
    : selectedDays.filter(value => value !== day)
}

export function notificationPatch<K extends NotificationSettingsField>(
  field: K,
  value: NotificationSettingsState[K],
  previous: NotificationSettingsState[K],
): EmailPreferenceUpdate {
  if (
    field === 'moderation_email_days_of_week' &&
    Array.isArray(previous) &&
    Array.isArray(value)
  ) {
    return {
      moderation_email_days_of_week: value,
      expected_moderation_email_days_of_week: previous,
    }
  }
  return { [field]: value } as unknown as EmailPreferenceUpdate
}
