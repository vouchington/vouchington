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

const meta = {
  title: 'WebSearch/WebSearchResultItem',
  component: WebSearchResultItem,
} satisfies Meta<typeof WebSearchResultItem>

export default meta
type Story = StoryObj<typeof meta>

export const ContentMatch: Story = {
  args: {
    returnHref: '/web-search?query=travel',
    result: {
      url: mockUrl,
      title: null,
      vouches: { count: 0, viewer_vouch_url_id: null },
      endorsements: [],
      snippet: 'An article about ⟦MARK⟧travel⟦/MARK⟧ destinations in Europe.',
      match_type: 'content',
    },
  },
}

export const UrlMatch: Story = {
  args: {
    returnHref: '/web-search?query=travel',
    result: {
      url: mockUrl,
      title: null,
      vouches: { count: 0, viewer_vouch_url_id: null },
      endorsements: [],
      snippet: null,
      match_type: 'url',
    },
  },
}

export const VouchedByPeopleIFollow: Story = {
  args: {
    returnHref: '/web-search?scope=following',
    result: {
      url: mockUrl,
      title: 'Ten quiet places to visit in Europe',
      snippet: null,
      match_type: null,
      vouches: { count: 12, viewer_vouch_url_id: null },
      endorsements: [
        { signal: 'vouched', users: [] },
        { signal: 'posted', users: [] },
      ],
    },
  },
}
