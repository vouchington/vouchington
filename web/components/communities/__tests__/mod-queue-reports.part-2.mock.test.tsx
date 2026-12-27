import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { CommunityModerationReport } from '@/types/api-responses'

const { mockOnError, mockPush } = vi.hoisted(() => ({
  mockOnError: vi.fn<VitestLooseMock>(),
  mockPush: vi.fn<VitestLooseMock>(),
}))

vi.mock(import('@/lib/api/client/modmail'), () => ({
  openModmailThreadForReport: vi.fn<VitestLooseMock>(),
}))
vi.mock(import('@/lib/api/client/community-ban-evasion'), () => ({
  confirmCommunityBanEvasion: vi.fn<() => Promise<void>>(),
  dismissCommunityBanEvasion: vi.fn<() => Promise<void>>(),
}))
vi.mock(import('@/lib/on-error'), () => ({ default: mockOnError }))
vi.mock(
  import('next/navigation'),
  () => ({ useRouter: () => ({ push: mockPush }) }) as unknown as typeof import('next/navigation'),
)

import { ModQueueReports } from '../mod-queue-reports'

describe('ModQueueReports authored language', () => {
  it.each([
    ['fr', '<img src=x> **reply**'],
    [
      'en',
      'I bought a ticket for the Saturday train after seeing the discount in this thread. The booking page showed the lower price until I reached checkout, where it added a service fee and a seat reservation. I asked the station agent about it this morning. She said the discount only applies to weekday departures and the seat reservation is optional. If you already paid the higher fare, keep your receipt and contact the ticket office before Friday. They can check the original booking and refund the difference. Use my referral code for another discount on your next trip.'.slice(
        0,
        500,
      ),
    ],
  ])('marks the %s comment independently of the root title', (language, text) => {
    const report = {
      id: 'report-1',
      entity_type: 'comment',
      entity_id: 'post-1',
      reason: 'spam',
      note: null,
      status: 'pending',
      target_label: 'Test Post',
      target_content: {
        kind: 'comment',
        preview: {
          declared_language: null,
          lingua_rs_detected_language: language,
          text,
          truncated: true,
        },
        text: 'عنوان الجذر',
        declared_language: 'ar',
        lingua_rs_detected_language: 'en',
      },
      target_path: '/posts/post-1',
      created_at: '2026-01-01T00:00:00Z',
    } as CommunityModerationReport

    render(
      <ModQueueReports
        communitySlug='my-community'
        loading={null}
        onResolve={vi.fn<VitestLooseMock>()}
        onSelectionToggle={vi.fn<VitestLooseMock>()}
        reports={[report]}
        selectedIds={new Set()}
      />,
    )

    const title = screen.getByText('عنوان الجذر')
    expect(title.closest('a')).toHaveAttribute('href', '/posts/post-1')
    expect(screen.getByText(text, { trim: false })).toHaveAttribute('lang', language)
    expect(screen.queryByRole('img')).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: /read more/i })).toHaveAttribute(
      'href',
      '/posts/post-1',
    )
    expect(title).toHaveAttribute('lang', 'ar')
    expect(title).toHaveAttribute('dir', 'rtl')
    expect(screen.getByText(/Comment on/)).not.toHaveAttribute('lang')
  })
})
