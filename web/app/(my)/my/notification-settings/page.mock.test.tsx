import '@/test-helpers/components/path-breadcrumbs.mock-support'
import { createTranslator } from '@ts-shared/ui-messages'
import { esMessages } from '@ts-shared/test-helpers/locale-catalogs.mts'
import { render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NotificationSettingsForm } from '@/components/my/notification-settings-form'
import { requireCurrentUser } from '@/lib/auth/require-current-user'
import { getTranslations } from '@/lib/i18n/get-translations'
import NotificationSettingsPage, { generateMetadata } from './page'

vi.mock(import('@/lib/i18n/get-translations'), () => ({
  getTranslations: vi.fn<VitestLooseMock>(),
}))
vi.mock(import('@/lib/auth/require-current-user'), () => ({
  requireCurrentUser: vi.fn<VitestLooseMock>(),
}))
vi.mock(import('@/components/my/notification-settings-form'), () => ({
  NotificationSettingsForm: vi.fn<VitestLooseMock>(() => <div />),
}))
vi.mock(import('@/components/my/settings-nav'), () => ({ SettingsNav: () => <div /> }))

const saved = {
  is_engagement_emails_enabled: false,
  news_digest_frequency: 'daily',
  is_moderation_emails_enabled: false,
  community_digest_frequency: 'never',
  moderation_email_cadence: 'weekly',
  moderation_email_days_of_week: [6],
  moderation_email_time_of_day: '18:30',
  moderation_email_timezone: 'Europe/Madrid',
}

describe('notification settings page', () => {
  beforeEach(() => {
    vi.mocked(getTranslations).mockResolvedValue(createTranslator('es', esMessages))
    vi.mocked(requireCurrentUser).mockResolvedValue({ id: 'user-1' } as never)
  })

  it('shows its title, heading and description in Spanish', async () => {
    render(await NotificationSettingsPage())

    expect(screen.getByRole('heading')).toHaveTextContent('Notificaciones')
    expect(
      screen.getByText('Gestiona tus preferencias de notificaciones por correo electrónico'),
    ).toBeInTheDocument()
    expect((await generateMetadata()).title).toBe('Configuración de notificaciones')
  })

  it.each([
    ['the saved settings', saved, saved],
    [
      'the defaults for a member without saved settings',
      {},
      {
        is_engagement_emails_enabled: true,
        news_digest_frequency: 'weekly',
        is_moderation_emails_enabled: true,
        community_digest_frequency: 'weekly',
        moderation_email_cadence: 'daily',
        moderation_email_days_of_week: [1, 2, 3, 4, 5],
        moderation_email_time_of_day: '09:00',
        moderation_email_timezone: 'America/Los_Angeles',
      },
    ],
  ])('gives the form %s', async (_name, user, initialSettings) => {
    vi.mocked(requireCurrentUser).mockResolvedValue({ id: 'user-1', ...user } as never)

    render(await NotificationSettingsPage())

    expect(vi.mocked(NotificationSettingsForm).mock.lastCall?.[0]).toEqual({ initialSettings })
  })
})
