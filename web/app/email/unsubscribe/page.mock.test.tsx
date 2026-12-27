import '@/test-helpers/i18n/mock-json-messages'
import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { previewEmailUnsubscribe } from '@/lib/api/server/email-unsubscribe'
import UnsubscribePage, { dynamic, generateMetadata } from './page'

vi.mock(import('@/lib/api/server/email-unsubscribe'), () => ({
  previewEmailUnsubscribe: vi.fn<typeof previewEmailUnsubscribe>(),
}))

describe('UnsubscribePage', () => {
  it.each([
    ['community_digest', 'community digests and moderation summaries'],
    ['news_digest', 'news digests'],
    ['outcome_emails', 'topics and news sources'],
  ] as const)('describes %s before submission', async (category, text) => {
    vi.mocked(previewEmailUnsubscribe).mockResolvedValueOnce(category)
    render(await UnsubscribePage({ searchParams: Promise.resolve({ token: 'signed-token' }) }))

    expect(screen.getByRole('heading', { name: 'Unsubscribe' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Unsubscribe' })).toBeEnabled()
    expect(screen.getByRole('status')).toHaveTextContent(text)
    expect(screen.getByRole('link', { name: 'Notification Settings' })).toHaveAttribute(
      'href',
      '/my/notification-settings',
    )
    expect(dynamic).toBe('force-dynamic')
    expect((await generateMetadata()).title).toBe('Unsubscribe')
  })

  it.each([{}, { token: 'invalid' }])('disables the form for %j', async params => {
    vi.mocked(previewEmailUnsubscribe).mockResolvedValueOnce(null)
    render(await UnsubscribePage({ searchParams: Promise.resolve(params) }))

    expect(screen.getByRole('alert')).toHaveTextContent('Invalid or missing unsubscribe token')
    expect(screen.getByRole('button', { name: 'Unsubscribe' })).toBeDisabled()
  })
})
