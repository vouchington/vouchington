import { act, fireEvent, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { navMockModule } from '@/test-helpers/next-navigation-mock'
import { asksThenStays, renderWithSiteLink } from '@/test-helpers/unsaved-changes'
import { submitForManualReview } from '@/lib/api/client/topic-claims'
import { DomainVerificationPanel } from '../domain-verification-panel'
import type { TopicClaim } from '@/types/topic-claims'

vi.mock(import('next/navigation'), () => navMockModule)
vi.mock(import('@/lib/api/client/topic-claims'), () => ({
  issueVerificationToken: vi.fn<VitestLooseMock>(),
  verifyDomain: vi.fn<VitestLooseMock>(),
  submitForManualReview: vi.fn<VitestLooseMock>(),
}))

const claim = { id: 'claim-1', submitted_at: null } as unknown as TopicClaim

describe('DomainVerificationPanel with unsent evidence', () => {
  it('asks until the evidence is submitted', async () => {
    vi.mocked(submitForManualReview).mockResolvedValue({ claim } as never)
    renderWithSiteLink(
      <DomainVerificationPanel
        topicIdOrSlug='topic-1'
        claim={claim}
        onVerified={() => undefined}
        hasHostname={false}
      />,
    )
    const evidence = screen.getByRole('textbox')
    fireEvent.change(evidence, { target: { value: 'I own it' } })
    expect(asksThenStays()).toBe(true)
    fireEvent.change(evidence, { target: { value: '' } })
    expect(asksThenStays()).toBe(false)
    fireEvent.change(evidence, { target: { value: 'I own it' } })
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /submit/i }))
    })
    expect(asksThenStays()).toBe(false)
  })
})
