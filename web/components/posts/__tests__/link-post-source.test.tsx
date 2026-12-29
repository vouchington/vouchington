import { fireEvent, render } from '@testing-library/react'
import { describe, it, expect, vi } from 'vitest'
import * as events from '@/lib/api/client/events'
import { makeEmbed } from '@/test-helpers/url-embed'
import { LinkPostMedia } from '../link-post-media'

describe('RSS article source clicks', () => {
  it.each([null, 'Title'])('observes RSS source links with title %s', title => {
    using queue = vi.spyOn(events, 'queueEvent').mockImplementation(() => {})
    const { getByRole } = render(
      <LinkPostMedia
        postId='post'
        embed={makeEmbed({
          title,
          rss_feed_item_id: 'rss',
          source_url: 'https://example.com/article',
        })}
        view='detail'
      />,
    )
    fireEvent.click(getByRole('link'))
    expect(queue).toHaveBeenCalledExactlyOnceWith({
      type: 'click',
      page_kind: 'post',
      page_id: 'post',
      target_kind: 'rss_feed_item',
      target_id: 'rss',
    })
  })
})
