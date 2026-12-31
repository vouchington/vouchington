import { esMessages } from '@ts-shared/test-helpers/locale-catalogs.mts'
import { render, screen } from '@testing-library/react'
import type { ReactElement } from 'react'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { UiLocaleProvider } from '@/lib/i18n/ui-locale-provider'
import { mergeMessages } from '@/lib/i18n/use-translations'
import { NotificationSettingsForm } from '../notification-settings-form'
import { PostDefaultsSection } from '../privacy-form/post-defaults-section'

vi.mock(import('@/lib/api/client/email-preferences'), () => ({
  getMyEmailPreferences: vi.fn<VitestLooseMock>(),
  updateMyEmailPreferences: vi.fn<VitestLooseMock>(),
}))

function renderInSpanish(page: ReactElement) {
  render(<UiLocaleProvider uiLocale='es'>{page}</UiLocaleProvider>)
}

describe('settings in Spanish', () => {
  beforeAll(() => mergeMessages('es', esMessages))

  it('translates the notification settings and the names of the days', () => {
    renderInSpanish(
      <NotificationSettingsForm
        initialSettings={{
          is_engagement_emails_enabled: true,
          news_digest_frequency: 'none',
          community_digest_frequency: 'daily',
          is_moderation_emails_enabled: true,
          moderation_email_cadence: 'selected_days',
          moderation_email_days_of_week: [1],
          moderation_email_time_of_day: '09:00',
          moderation_email_timezone: 'America/Los_Angeles',
        }}
      />,
    )

    expect(screen.getByLabelText('Resumen de noticias')).toHaveTextContent('Nunca')
    expect(screen.getByLabelText('Resumen de la comunidad')).toHaveTextContent('Cada día')
    expect(screen.getByLabelText('Frecuencia')).toHaveTextContent('Días elegidos')
    expect(screen.getByRole('checkbox', { name: 'lun' })).toBeChecked()
    expect(screen.getByRole('checkbox', { name: 'dom' })).not.toBeChecked()
  })

  it('translates the choices for new posts', () => {
    renderInSpanish(
      <PostDefaultsSection
        pending={new Set()}
        settings={{
          cards_visibility: 'everyone',
          rewards_program_statuses_visibility: 'everyone',
          spending_categories_visibility: 'everyone',
          follows_visibility: 'everyone',
          topic_follows_visibility: 'everyone',
          rss_feed_follows_visibility: 'everyone',
          community_memberships_visibility: 'everyone',
          followers_visibility: 'everyone',
          likes_visibility: 'everyone',
          shares_visibility: 'everyone',
          direct_messages_audience: 'everyone',
          default_post_broadcast: 'mutual_followers',
          default_post_privacy: 'private',
        }}
        onChange={vi.fn<VitestLooseMock>()}
      />,
    )

    expect(
      screen.getByLabelText('Audiencia predeterminada de las publicaciones'),
    ).toHaveTextContent('Seguidores mutuos')
    expect(
      screen.getByLabelText('Privacidad predeterminada de las publicaciones'),
    ).toHaveTextContent('Privada')
  })
})
