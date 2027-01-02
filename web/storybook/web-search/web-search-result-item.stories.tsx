import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { WebSearchResultItem } from '@/components/web-search/web-search-result-item'

const mockUrl = {
  __entity_type: 'url' as const,
  id: 'url-1',
  url: 'https://example.com/article-about-travel',
  pathname: '/article-about-travel',
  search_params: {},
  canonical_url_id: null,
  hostname: {
    __entity_type: 'hostname' as const,
    id: 'h1',
    hostname: 'example.com',
    topic_id: null,
  },
}

function vouch(count: number) {
  return {
    vouches: { count, count_capped: false, viewer_vouch_url_id: null },
    isSaving: false,
    handleToggle: () => Promise.resolve(),
  }
}

const meta = {
  title: 'WebSearch/WebSearchResultItem',
  component: WebSearchResultItem,
} satisfies Meta<typeof WebSearchResultItem>

export default meta
type Story = StoryObj<typeof meta>

export const ContentMatch: Story = {
  args: {
    returnHref: '/web-search?query=travel',
    vouch: vouch(0),
    result: {
      url: mockUrl,
      title: null,
      description: null,
      vouches: { count: 0, count_capped: false, viewer_vouch_url_id: null },
      endorsements: [],
      snippet: 'An article about ⟦MARK⟧travel⟦/MARK⟧ destinations in Europe.',
      match_type: 'content',
    },
  },
}

export const UrlMatch: Story = {
  args: {
    returnHref: '/web-search?query=travel',
    vouch: vouch(0),
    result: {
      url: mockUrl,
      title: null,
      description: null,
      vouches: { count: 0, count_capped: false, viewer_vouch_url_id: null },
      endorsements: [],
      snippet: null,
      match_type: 'url',
    },
  },
}

export const VouchedByPeopleIFollow: Story = {
  args: {
    returnHref: '/web-search?scope=following',
    vouch: vouch(12),
    result: {
      url: mockUrl,
      title: 'Ten quiet places to visit in Europe',
      description: 'A guide to quiet mountain villages and coastal walks.',
      snippet: null,
      match_type: null,
      vouches: { count: 12, count_capped: false, viewer_vouch_url_id: null },
      endorsements: [
        { signal: 'vouched', users: [] },
        { signal: 'posted', users: [] },
      ],
    },
  },
}
