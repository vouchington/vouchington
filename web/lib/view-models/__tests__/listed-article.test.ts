import { describe, expect, it } from 'vitest'
import { makeRssFeedItem, makeRssFeedItemsFeedResponse } from '@/test-helpers/api-responses'
import { ITEM_ID, videoEmbed } from '@/test-helpers/rss-feed-item-modal'
import type { ElectionVote } from '@/types/posts'
import type { RssFeedItemElection } from '@/types/rss-feed-items'
import { listedArticle } from '../listed-article'

const OTHER_ID = '22222222-2222-4222-8222-222222222222'
const item = makeRssFeedItem({ id: ITEM_ID })
const list = makeRssFeedItemsFeedResponse({
  rssFeedItems: [item, makeRssFeedItem({ id: OTHER_ID })],
})

const election = (id: string, score: number): RssFeedItemElection => ({
  __entity_type: 'rss_feed_item_election',
  id,
  votes_score_net: score,
  votes_count_up: score,
  votes_count_down: 0,
})
const vote = (entityId: string, choice: ElectionVote['choice']): ElectionVote => ({
  __entity_type: 'election_vote',
  entity_id: entityId,
  user_id: 'reader',
  choice,
  created_at: '2026-06-20T12:00:00Z',
})

describe('listedArticle', () => {
  it('takes only the opened article out of the list', () => {
    const article = listedArticle(
      {
        ...list,
        rss_feed_item_elections: {
          [ITEM_ID]: election(ITEM_ID, 3),
          [OTHER_ID]: election(OTHER_ID, 8),
        },
        election_votes: { [ITEM_ID]: vote(ITEM_ID, 'like'), [OTHER_ID]: vote(OTHER_ID, 'dislike') },
        rss_feed_item_content_html: { [ITEM_ID]: '<p>Opened</p>', [OTHER_ID]: '<p>Other</p>' },
        rss_feed_item_thumbnail_url: { [ITEM_ID]: '/opened.jpg', [OTHER_ID]: '/other.jpg' },
        rss_feed_item_embeds: {
          [ITEM_ID]: videoEmbed,
          [OTHER_ID]: { ...videoEmbed, rss_feed_item_id: OTHER_ID },
        },
        bookmarks: { [ITEM_ID]: { save: true }, [OTHER_ID]: { hide: true } },
      },
      ITEM_ID,
    )
    expect(article).toEqual({
      rss_feed_item: item,
      rss_feed_item_election: election(ITEM_ID, 3),
      content_html: '<p>Opened</p>',
      rss_feed_item_thumbnail_url: { [ITEM_ID]: '/opened.jpg' },
      rss_feed_item_embeds: { [ITEM_ID]: videoEmbed },
      election_vote: vote(ITEM_ID, 'like'),
      bookmarks: { [ITEM_ID]: { save: true } },
    })
  })

  it('leaves out what the list does not have for the article', () => {
    expect(listedArticle(list, ITEM_ID)).toEqual({
      rss_feed_item: item,
      rss_feed_item_election: null,
      content_html: null,
      rss_feed_item_thumbnail_url: {},
      rss_feed_item_embeds: {},
      election_vote: undefined,
      bookmarks: {},
    })
  })

  it('has no article for an id outside the list', () => {
    expect(listedArticle(list, 'missing')).toBeUndefined()
  })
})
