import { act, fireEvent, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { navMockModule } from '@/test-helpers/next-navigation-mock'
import { asksThenStays, renderWithSiteLink, typeInto } from '@/test-helpers/unsaved-changes'
import { prompt } from '@/test-helpers/components/communities/community-agent-prompt-item.mock-support'
import { makeCommunity } from '@/test-helpers/api-responses/communities'
import { recordCommunityAutomodFeedback } from '@/lib/api/client/community-automod'
import { activateCommunityRestrictions } from '@/lib/api/client/community-restrictions'
import { CommunityAgentPromptTestPanel } from '../community-agent-prompt-test-panel'
import { CommunityAutomodReviewPanel } from '../community-automod-review-panel'
import { CommunityRaidModePanel } from '../community-raid-mode-panel'
import type { CommunityAutomodAction } from '@/types/api-responses'

vi.mock(import('next/navigation'), () => navMockModule)
vi.mock(import('@/lib/api/client/community-automod'), () => ({
  recordCommunityAutomodFeedback: vi.fn<VitestLooseMock>(),
}))
vi.mock(import('@/lib/api/client/community-restrictions'), () => ({
  activateCommunityRestrictions: vi.fn<VitestLooseMock>(),
  liftCommunityRestriction: vi.fn<VitestLooseMock>(),
  getRestrictionCommunitySlug: async () => 'test-community',
  getCommunityRestrictionPage: vi.fn<VitestLooseMock>(),
}))

const automodAction = {
  source_key: 'agent_moderation:1',
  source_type: 'agent_moderation',
  post_id: 'post-1',
  community_id: 'community-1',
  title: 'Review this post',
  authored_title: 'Review this post',
  declared_language: null,
  lingua_rs_detected_language: 'en',
  markdown_preview: 'Removed post.',
  categories: [],
  confidence_score: null,
  automod_action: null,
  current_state: 'rejected',
  feedback_label: null,
  rule_text: null,
  post_href: '/discussion/post-1',
} as unknown as CommunityAutomodAction

describe('community moderation forms with unsent text', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(recordCommunityAutomodFeedback).mockResolvedValue({ applied_action: true } as never)
    vi.mocked(activateCommunityRestrictions).mockResolvedValue({} as never)
  })

  it('asks about a simulation prompt that differs from the saved one', () => {
    const saved = prompt({})
    renderWithSiteLink(
      <CommunityAgentPromptTestPanel
        prompt={saved}
        communitySlug='cards'
      />,
    )
    typeInto('Simulation prompt', 'A different prompt')
    expect(asksThenStays()).toBe(true)
    typeInto('Simulation prompt', saved.prompt)
    expect(asksThenStays()).toBe(false)
  })

  it('asks about an automod note until the review is saved', async () => {
    renderWithSiteLink(
      <CommunityAutomodReviewPanel
        actions={[automodAction]}
        communitySlug='cards'
        stats={{ total_count: 1, false_positive_count: 0, false_positive_rate: 0 }}
      />,
    )
    const note = screen.getByPlaceholderText(/moderator note/i)
    fireEvent.change(note, { target: { value: 'Spam' } })
    expect(asksThenStays()).toBe(true)
    fireEvent.change(note, { target: { value: '' } })
    expect(asksThenStays()).toBe(false)
    fireEvent.change(note, { target: { value: 'Spam' } })
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /reinstate/i }))
    })
    expect(asksThenStays()).toBe(false)
  })

  it('asks about a raid mode reason until raid mode starts', async () => {
    renderWithSiteLink(
      <CommunityRaidModePanel
        community={makeCommunity()}
        initialData={{
          results: [],
          community_restrictions: {},
          page_info: { has_next_page: false, start_cursor: null, end_cursor: null },
        }}
      />,
    )
    typeInto('Reason', 'Brigade')
    expect(asksThenStays()).toBe(true)
    typeInto('Reason', '')
    expect(asksThenStays()).toBe(false)
    typeInto('Reason', 'Brigade')
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Activate' }))
    })
    expect(asksThenStays()).toBe(false)
  })
})
