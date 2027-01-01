import { vi } from 'vitest'
import type { EmailPreferences } from '@/lib/api/client/email-preferences'

const preferences: EmailPreferences = {
  is_engagement_emails_enabled: true,
  news_digest_frequency: 'weekly',
  is_moderation_emails_enabled: true,
  community_digest_frequency: 'weekly',
  moderation_email_cadence: 'daily',
  moderation_email_days_of_week: [1, 2, 3, 4, 5],
  moderation_email_time_of_day: '09:00',
  moderation_email_timezone: null,
}

const { mockOnError, mockOnSuccess } = vi.hoisted(() => ({
  mockOnError: vi.fn<VitestLooseMock>(),
  mockOnSuccess: vi.fn<VitestLooseMock>(),
}))
vi.mock(import('@/lib/on-error'), () => ({ default: mockOnError, onSuccess: mockOnSuccess }))
vi.mock(import('@/lib/i18n/use-translations'), () => ({
  useTranslations: () => (key: string) => key,
}))

export { preferences, mockOnError, mockOnSuccess }
