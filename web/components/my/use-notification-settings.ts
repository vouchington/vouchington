'use client'

import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { getMyEmailPreferences, updateMyEmailPreferences } from '@/lib/api/client/email-preferences'
import { ApiError } from '@vouchington/api-client'
import { broadcastChange } from '@/lib/preferences/cross-tab'
import onError, { onSuccess } from '@/lib/on-error'
import { useTranslations } from '@/lib/i18n/use-translations'
import type {
  NotificationSettingsField,
  NotificationSettingsState,
  UpdateNotificationSetting,
} from './notification-settings-types'
import { autoResolveModerationTimezone } from './notification-settings-timezone-initialization'
import {
  getTimeZoneOptions,
  initialFieldGenerations,
  notificationPatch,
  notificationFieldsToApply,
  hasSavedTimeZone,
  settingsValueEquals,
  toNotificationSettings,
  toggleDay,
} from './notification-settings-utils'

export function useNotificationSettings(initialSettings: NotificationSettingsState) {
  const t = useTranslations()
  const [pending, setPending] = useState<Set<NotificationSettingsField>>(new Set())
  const [recoveringWeekdays, setRecoveringWeekdays] = useState(false)
  const [settings, setSettings] = useState<NotificationSettingsState>(initialSettings)
  const [loadError, setLoadError] = useState(false)
  const [loadingSettings, setLoadingSettings] = useState(false)
  const settingsRef = useRef<NotificationSettingsState>(initialSettings)
  const savedSettings = useRef<NotificationSettingsState>(initialSettings)
  const pendingFields = useRef<Set<NotificationSettingsField>>(new Set())
  const generations = useRef(initialFieldGenerations(initialSettings))
  const dirtyDraftFields = useRef<Set<NotificationSettingsField>>(new Set())
  const autoResolvedModerationTimezone = useRef(false)
  const autoResolvingModerationTimezone = useRef(false)
  const loadGeneration = useRef(0)
  function setCurrentSettings(
    updater: (current: NotificationSettingsState) => NotificationSettingsState,
  ) {
    const next = updater(settingsRef.current)
    settingsRef.current = next
    setSettings(next)
  }
  function markNotificationSettingDirty(field: NotificationSettingsField) {
    dirtyDraftFields.current.add(field)
  }
  const updateNotificationSetting: UpdateNotificationSetting = async (
    field,
    value,
    optimistic = true,
    allowSavedDuplicate = false,
  ) => {
    if (pendingFields.current.has(field)) return false
    if (field === 'moderation_email_days_of_week' && recoveringWeekdays) return false
    if (!allowSavedDuplicate && settingsValueEquals(savedSettings.current[field], value)) {
      dirtyDraftFields.current.delete(field)
      return false
    }

    const generation = generations.current[field] + 1
    generations.current[field] = generation
    dirtyDraftFields.current.delete(field)
    const previousValue = savedSettings.current[field]
    pendingFields.current.add(field)
    setPending(new Set(pendingFields.current))
    if (optimistic) setCurrentSettings(current => ({ ...current, [field]: value }))

    let stale = false
    try {
      const patch = notificationPatch(field, value, previousValue)
      const response = await updateMyEmailPreferences(patch)
      broadcastChange('settings')
      if (generations.current[field] !== generation) return false

      const refreshed = savedSettings.current[field]
      const serverValue = settingsValueEquals(previousValue, refreshed)
        ? toNotificationSettings(response.email_preferences)[field]
        : refreshed
      savedSettings.current = { ...savedSettings.current, [field]: serverValue }
      setCurrentSettings(current => ({ ...current, [field]: serverValue }))
      onSuccess(t('extracted.actions.notificationSettingUpdated_b217ddaf'))
      return true
    } catch (err) {
      if (generations.current[field] !== generation) return false

      setCurrentSettings(current => ({ ...current, [field]: savedSettings.current[field] }))
      stale =
        field === 'moderation_email_days_of_week' && err instanceof ApiError && err.status === 409
      onError(err, {
        fallback: stale
          ? t('settings.notificationSettings.daysChanged')
          : t('extracted.actions.failedToUpdateNotificationSetting_069cb184'),
        ...(stale && { useServerMessage: false }),
        tags: { form: 'my-notification-settings', field },
      })
      return false
    } finally {
      if (generations.current[field] === generation) {
        pendingFields.current.delete(field)
        setPending(new Set(pendingFields.current))
        if (stale) {
          setRecoveringWeekdays(true)
          void loadSettings()
        }
      }
    }
  }
  async function loadSettings() {
    const generation = loadGeneration.current + 1
    loadGeneration.current = generation
    const fieldGenerations = { ...generations.current }
    const fieldsPendingAtLoad = new Set(pendingFields.current)
    setLoadingSettings(true)
    try {
      const response = await getMyEmailPreferences()
      if (loadGeneration.current !== generation) return
      const loaded = toNotificationSettings(response.email_preferences)
      const [savedFieldsToLoad, renderedFieldsToLoad] = notificationFieldsToApply(
        loaded,
        dirtyDraftFields.current,
        field =>
          !fieldsPendingAtLoad.has(field) && generations.current[field] === fieldGenerations[field],
      )
      savedSettings.current = { ...savedSettings.current, ...savedFieldsToLoad }
      setCurrentSettings(current => ({ ...current, ...renderedFieldsToLoad }))
      setLoadError(false)

      if (
        hasSavedTimeZone(response.email_preferences.moderation_email_timezone) ||
        fieldsPendingAtLoad.has('moderation_email_timezone') ||
        generations.current.moderation_email_timezone !== fieldGenerations.moderation_email_timezone
      ) {
        return
      }
      autoResolveModerationTimezone({
        resolved: autoResolvedModerationTimezone,
        resolving: autoResolvingModerationTimezone,
        updateNotificationSetting,
      })
    } catch (err) {
      if (loadGeneration.current !== generation) return
      setLoadError(true)
      onError(err, {
        fallback: t('settings.notificationSettings.loadErrorFallback'),
        tags: { form: 'my-notification-settings' },
      })
    } finally {
      if (loadGeneration.current === generation) {
        setLoadingSettings(false)
        setRecoveringWeekdays(false)
      }
    }
  }

  // Remember refreshed values behind pending edits without invalidating their saves.
  const applyRefresh = useEffectEvent(() => {
    const [saved, rendered] = notificationFieldsToApply(
      initialSettings,
      new Set([...dirtyDraftFields.current, ...pendingFields.current]),
      field => !settingsValueEquals(savedSettings.current[field], initialSettings[field]),
    )
    const changed = Object.keys(saved) as NotificationSettingsField[]
    if (!changed.length) return
    for (const field of changed) {
      if (!pendingFields.current.has(field)) generations.current[field] += 1
    }
    savedSettings.current = { ...savedSettings.current, ...saved }
    setCurrentSettings(current => ({ ...current, ...rendered }))
  })
  useEffect(() => {
    applyRefresh()
  }, [initialSettings])

  const loadSettingsFromEffect = useEffectEvent(loadSettings)
  useEffect(() => {
    void Promise.resolve().then(loadSettingsFromEffect)
  }, [])

  function handleDayToggle(day: number, checked: boolean) {
    const days = toggleDay(settingsRef.current.moderation_email_days_of_week, day, checked)
    if (days.length) void updateNotificationSetting('moderation_email_days_of_week', days)
  }

  return {
    pending: recoveringWeekdays ? new Set(pending).add('moderation_email_days_of_week') : pending,
    settings,
    loadError,
    loadingSettings,
    loadSettings,
    setCurrentSettings,
    markNotificationSettingDirty,
    updateNotificationSetting,
    handleDayToggle,
    timezoneOptions: getTimeZoneOptions(settings.moderation_email_timezone),
  }
}
