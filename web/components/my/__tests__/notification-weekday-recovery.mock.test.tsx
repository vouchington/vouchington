import {
  preferences,
  mockOnError,
  mockOnSuccess,
} from '../test-helpers/notification-settings-hook-setup'
import { act, renderHook } from '@testing-library/react'
import { ApiError } from '@vouchington/api-client'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useNotificationSettings } from '../use-notification-settings'
import {
  getMyEmailPreferences,
  updateMyEmailPreferences,
  type EmailPreferences,
} from '@/lib/api/client/email-preferences'

vi.mock(import('@/lib/api/client/email-preferences'), () => ({
  getMyEmailPreferences: vi.fn<VitestLooseMock>(),
  updateMyEmailPreferences: vi.fn<VitestLooseMock>(),
}))
describe('weekday conflict recovery', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  const days = 'moderation_email_days_of_week'
  async function startRecovery() {
    const initial = { ...preferences, moderation_email_timezone: 'UTC' }
    const recovery = Promise.withResolvers<{ email_preferences: EmailPreferences }>()
    vi.mocked(getMyEmailPreferences)
      .mockResolvedValueOnce({ email_preferences: initial })
      .mockReturnValueOnce(recovery.promise)
    const error = new ApiError('stale weekdays', 409)
    vi.mocked(updateMyEmailPreferences).mockRejectedValueOnce(error)
    const { result } = renderHook(useNotificationSettings, { initialProps: initial })
    await act(async () => {
      result.current.handleDayToggle(5, false)
    })
    expect(getMyEmailPreferences).toHaveBeenCalledTimes(2)
    expect(mockOnError).toHaveBeenCalledWith(
      error,
      expect.objectContaining({
        fallback: 'settings.notificationSettings.daysChanged',
        useServerMessage: false,
      }),
    )
    expect(mockOnSuccess).not.toHaveBeenCalled()
    expect(result.current.pending).toEqual(new Set([days]))
    return { result, recovery }
  }

  const saved = {
    email_preferences: { ...preferences, moderation_email_timezone: 'UTC', [days]: [3] },
  }

  it('keeps other preferences editable and applies saved weekdays before release', async () => {
    const { result, recovery } = await startRecovery()
    vi.mocked(updateMyEmailPreferences).mockResolvedValueOnce({
      email_preferences: { ...preferences, is_engagement_emails_enabled: false },
    })
    await act(async () => {
      result.current.handleDayToggle(5, false)
      expect(
        await result.current.updateNotificationSetting('is_engagement_emails_enabled', false),
      ).toBe(true)
    })
    expect(updateMyEmailPreferences).toHaveBeenCalledTimes(2)
    expect(result.current.pending.has(days)).toBe(true)
    await act(async () => recovery.resolve(saved))
    expect(result.current.settings[days]).toEqual([3])
    expect(result.current.settings.is_engagement_emails_enabled).toBe(false)
    expect(result.current.pending.size).toBe(0)
  })

  it('releases rolled back weekdays on failure', async () => {
    const { result, recovery } = await startRecovery()
    await act(async () => recovery.reject(new Error('offline')))
    expect(result.current.settings[days]).toEqual(preferences[days])
    expect(result.current.pending.has(days)).toBe(false)
  })

  it.each([true, false])(
    'lets the newest load release weekdays (older finishes first=%s)',
    async olderFirst => {
      const { result, recovery } = await startRecovery()
      const newer = Promise.withResolvers<{ email_preferences: EmailPreferences }>()
      vi.mocked(getMyEmailPreferences).mockReturnValueOnce(newer.promise)
      act(() => {
        void result.current.loadSettings()
      })
      if (olderFirst) await act(async () => recovery.resolve({ email_preferences: preferences }))
      expect(result.current.pending.has(days)).toBe(true)
      await act(async () => newer.resolve(saved))
      expect(result.current.pending.has(days)).toBe(false)
      if (!olderFirst) await act(async () => recovery.resolve({ email_preferences: preferences }))
      expect(result.current.settings[days]).toEqual([3])
    },
  )
})
