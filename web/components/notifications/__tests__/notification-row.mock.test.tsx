import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'

vi.mock(
  import('@/components/shared/time-ago'),
  () =>
    ({
      TimeAgo: ({ date }: { date: string }) => <span data-testid='time-ago'>{date}</span>,
    }) as unknown as typeof import('@/components/shared/time-ago'),
)

vi.mock(import('../notification-icon'), () => ({
  NotificationIcon: ({ entityType }: { entityType: string }) => (
    <span data-testid='notification-icon'>{entityType}</span>
  ),
}))

import { NotificationRow } from '../notification-row'
import { UiLocaleProvider } from '@/lib/i18n/ui-locale-provider'
import { mergeMessages } from '@/lib/i18n/use-translations'
import { esMessages } from '@ts-shared/test-helpers/locale-catalogs.mts'
import type { NotificationListNotification } from '../notification-list'

const baseNotification: NotificationListNotification = {
  id: 'notif-1',
  entity_type: 'referral_click',
  kind: 'referral_click',
  params: {},
  read_at: null,
  created_at: '2026-01-01T00:00:00.000Z',
  target_path: '/my/referrals',
}

const warning: NotificationListNotification = {
  ...baseNotification,
  entity_type: 'user_warning',
  kind: 'user_warning',
  user_warning_id: 'warning-1',
}

const withBody = (text: string) => ({
  notification: warning,
  hydration: { public_texts: { 'warning-1': text } },
})

describe('NotificationRow', () => {
  it.each([false, true])('localizes household invitation copy (compact: %s)', compact => {
    mergeMessages('es', esMessages)
    render(
      <UiLocaleProvider uiLocale='es'>
        <NotificationRow
          notification={{
            ...baseNotification,
            entity_type: 'household_invitation',
            kind: 'household_invitation',
          }}
          onOpen={vi.fn<() => void>()}
          onDelete={vi.fn<() => void>()}
          compact={compact}
        />
      </UiLocaleProvider>,
    )

    expect(screen.getByText('Invitación al hogar')).toBeInTheDocument()
    expect(screen.getByText('Te han invitado a unirte a un hogar.')).toBeInTheDocument()
    expect(screen.queryByText('Household invitation')).not.toBeInTheDocument()
    expect(screen.queryByText('You have been invited to join a household.')).not.toBeInTheDocument()
  })

  it.each([false, true])(
    'gives a sender note its own language and direction (compact: %s)',
    compact => {
      render(
        <NotificationRow
          notification={{
            ...baseNotification,
            entity_type: 'rss_feed_item',
            kind: 'rss_item_manual_send',
          }}
          hydration={{ public_texts: { 'notif-1': 'مرحبا' } }}
          onOpen={vi.fn<() => void>()}
          onDelete={vi.fn<() => void>()}
          compact={compact}
        />,
      )

      expect(screen.getByText('مرحبا')).toHaveAttribute('dir', 'auto')
      expect(screen.getByText('مرحبا')).toHaveAttribute('lang', '')
      // The note is a block of its own, so its direction never reorders the app's sentence.
      expect(screen.getByText('مرحبا').textContent).toBe('مرحبا')
      expect(screen.getByText('مرحبا').parentElement?.tagName).toBe('BUTTON')
    },
  )

  describe('non-compact mode', () => {
    it('renders the title and calls onOpen when the main button is clicked', () => {
      const onOpen = vi.fn<VitestLooseMock>()
      const onDelete = vi.fn<VitestLooseMock>()
      render(
        <NotificationRow
          notification={baseNotification}
          onOpen={onOpen}
          onDelete={onDelete}
        />,
      )

      expect(screen.getByText('Someone clicked your referral link')).toBeInTheDocument()
      expect(screen.getByTestId('notification-icon')).toBeInTheDocument()
      expect(screen.getByTestId('time-ago')).toBeInTheDocument()

      fireEvent.click(screen.getByRole('button', { name: /Someone clicked your referral link/i }))
      expect(onOpen).toHaveBeenCalledWith(baseNotification)
    })

    it('calls onDelete when the delete button is clicked', () => {
      const onOpen = vi.fn<VitestLooseMock>()
      const onDelete = vi.fn<VitestLooseMock>()
      render(
        <NotificationRow
          notification={baseNotification}
          onOpen={onOpen}
          onDelete={onDelete}
        />,
      )

      fireEvent.click(screen.getByRole('button', { name: 'Delete notification' }))
      expect(onDelete).toHaveBeenCalledWith('notif-1')
    })

    it('renders body text when body is provided', () => {
      render(
        <NotificationRow
          {...withBody('Notification body text')}
          onOpen={vi.fn<VitestLooseMock>()}
          onDelete={vi.fn<VitestLooseMock>()}
        />,
      )

      expect(screen.getByText('Notification body text')).toBeInTheDocument()
    })

    it('does not render body text when the notification has none', () => {
      render(
        <NotificationRow
          notification={baseNotification}
          onOpen={vi.fn<VitestLooseMock>()}
          onDelete={vi.fn<VitestLooseMock>()}
        />,
      )

      expect(screen.queryByText('Notification body text')).not.toBeInTheDocument()
    })

    it('shows unread indicator when read_at is null', () => {
      const { container } = render(
        <NotificationRow
          notification={{ ...baseNotification, read_at: null }}
          onOpen={vi.fn<VitestLooseMock>()}
          onDelete={vi.fn<VitestLooseMock>()}
        />,
      )

      expect(container.querySelector('[data-pw="notification-unread-indicator"]')).not.toBeNull()
    })

    it('does not show unread indicator when read_at is set', () => {
      const { container } = render(
        <NotificationRow
          notification={{ ...baseNotification, read_at: '2026-01-01T00:00:00.000Z' }}
          onOpen={vi.fn<VitestLooseMock>()}
          onDelete={vi.fn<VitestLooseMock>()}
        />,
      )

      expect(container.querySelector('[data-pw="notification-unread-indicator"]')).toBeNull()
    })
  })

  describe('compact mode', () => {
    it('renders the title and calls onOpen when the main button is clicked', () => {
      const onOpen = vi.fn<VitestLooseMock>()
      const onDelete = vi.fn<VitestLooseMock>()
      render(
        <NotificationRow
          notification={baseNotification}
          onOpen={onOpen}
          onDelete={onDelete}
          compact
        />,
      )

      expect(screen.getByText('Someone clicked your referral link')).toBeInTheDocument()
      expect(screen.getByTestId('notification-icon')).toBeInTheDocument()

      fireEvent.click(screen.getByRole('button', { name: /Someone clicked your referral link/i }))
      expect(onOpen).toHaveBeenCalledWith(baseNotification)
    })

    it('calls onDelete when the delete button is clicked', () => {
      const onOpen = vi.fn<VitestLooseMock>()
      const onDelete = vi.fn<VitestLooseMock>()
      render(
        <NotificationRow
          notification={baseNotification}
          onOpen={onOpen}
          onDelete={onDelete}
          compact
        />,
      )

      fireEvent.click(screen.getByRole('button', { name: 'Delete notification' }))
      expect(onDelete).toHaveBeenCalledWith('notif-1')
    })

    it('renders body text when body is provided', () => {
      render(
        <NotificationRow
          {...withBody('Compact body text')}
          onOpen={vi.fn<VitestLooseMock>()}
          onDelete={vi.fn<VitestLooseMock>()}
          compact
        />,
      )

      expect(screen.getByText('Compact body text')).toBeInTheDocument()
    })

    it('does not render body text when the notification has none', () => {
      render(
        <NotificationRow
          notification={baseNotification}
          onOpen={vi.fn<VitestLooseMock>()}
          onDelete={vi.fn<VitestLooseMock>()}
          compact
        />,
      )

      expect(screen.queryByText('Compact body text')).not.toBeInTheDocument()
    })

    it('does not render TimeAgo in compact mode', () => {
      render(
        <NotificationRow
          notification={baseNotification}
          onOpen={vi.fn<VitestLooseMock>()}
          onDelete={vi.fn<VitestLooseMock>()}
          compact
        />,
      )

      expect(screen.queryByTestId('time-ago')).not.toBeInTheDocument()
    })
  })
})
