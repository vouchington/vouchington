import '@/test-helpers/i18n/mock-json-messages'
import { mockRedirect } from '@/test-helpers/lib/routes/topic-subpage-factories.mock-support'

import { beforeEach, describe, expect, it, vi } from 'vitest'

import { render, screen } from '@testing-library/react'

import { createTopicDiscussionsPage } from '../topic-navigation-factories'

import { createTopicReferralLinksPage } from '../topic-referral-factories'

import { getOfficialReferralLinks, getTopic } from '@/lib/api/server'
import { getCurrentUser } from '@/lib/auth/get-current-user'
import { OfficialReferralLinkForm } from '@/components/admin/official-referral-links/official-referral-link-form'

const baseTopic = {
  __entity_type: 'topic' as const,
  id: 'topic-1',
  name: 'Test Topic',
  slug: 'test-topic',
  topic_type: 'topic' as const,
  is_noindexed: false,
  should_allow_reviews: true,
  markdown: '',
  aliases: [],
  created_at: '2026-01-01T00:00:00.000Z',
  hostname_id: null,
  hostname: null,
  logo_image_id: null,
  hero_image_id: null,
  rewards_program_id: null,
  referral_program_id: null,
  created_by: { id: 'u1', display_name: null, display_name_url_id: null },
  updated_by: { id: 'u1', display_name: null, display_name_url_id: null },
}

const baseTopicData = {
  topic: baseTopic,
  topic_metrics: null,
  topic_categories: [],
  html: null,
  topic_content_update: null,
}

describe('topic factory functions', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(getTopic).mockResolvedValue(baseTopicData as never)
  })

  describe('createTopicReferralLinksPage', () => {
    const { default: ReferralLinksPage } = createTopicReferralLinksPage('referral-program')

    it('calls notFound when topic has no referral program', async () => {
      vi.mocked(getTopic).mockResolvedValue({
        ...baseTopicData,
        topic: { ...baseTopic, topic_type: 'topic' as const, referral_program_id: null },
      } as never)

      await expect(
        ReferralLinksPage({ params: Promise.resolve({ id: 'topic-1' }) }),
      ).rejects.toThrow('notFound')
    })

    it('calls notFound when topic is not found', async () => {
      vi.mocked(getTopic).mockResolvedValue(null)

      await expect(
        ReferralLinksPage({ params: Promise.resolve({ id: 'missing' }) }),
      ).rejects.toThrow('notFound')
    })

    it('renders referral links page for a referral_program topic', async () => {
      vi.mocked(getTopic).mockResolvedValue({
        ...baseTopicData,
        topic: { ...baseTopic, topic_type: 'referral_program' as const },
      } as never)

      const result = await ReferralLinksPage({ params: Promise.resolve({ id: 'topic-1' }) })
      render(result)
      expect(screen.getByText('Referral Links')).toBeInTheDocument()
      expect(getOfficialReferralLinks).not.toHaveBeenCalled()
      expect(OfficialReferralLinkForm).not.toHaveBeenCalled()
    })

    it('passes the program cursor and only the displayed link fields to the admin form', async () => {
      vi.mocked(getCurrentUser).mockResolvedValueOnce({
        id: 'admin',
        roles: ['administrator'],
      } as never)
      vi.mocked(getTopic).mockResolvedValueOnce({
        ...baseTopicData,
        topic: { ...baseTopic, referral_program_id: 'program-1' },
      } as never)
      const link = {
        id: 'link-1',
        url: 'https://example.com/ref',
        label: 'Link',
        activated_at: '2026-01-01',
      }
      const serverLink = { ...link, created_by_id: 'admin', url_id: 'url-1' }
      const page_info = { has_next_page: true, start_cursor: 'first', end_cursor: 'next' }
      vi.mocked(getOfficialReferralLinks).mockResolvedValueOnce({
        official_referral_links: [serverLink],
        page_info,
      })

      render(await ReferralLinksPage({ params: Promise.resolve({ id: 'topic-1' }) }))

      expect(getOfficialReferralLinks).toHaveBeenCalledWith('program-1')
      expect(screen.getByTestId('official-form')).toBeInTheDocument()
      expect(vi.mocked(OfficialReferralLinkForm).mock.calls[0]?.[0]).toEqual({
        referralProgramId: 'program-1',
        initialData: { official_referral_links: [link], page_info },
        validationInfo: null,
      })
    })
  })

  describe('createTopicDiscussionsPage', () => {
    const { default: DiscussionsPage } = createTopicDiscussionsPage('topic')

    it('redirects to /posts subpage', async () => {
      await expect(DiscussionsPage({ params: Promise.resolve({ id: 'topic-1' }) })).rejects.toThrow(
        'redirect',
      )
      expect(mockRedirect).toHaveBeenCalledWith('/topic/topic-1/posts')
    })
  })
})
