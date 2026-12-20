import { describe, expect, it } from 'vitest'
import { validateApiResponseContract } from '../../test-helpers/api-response-contract.mts'
import { nativeStoryFirstPage } from '../../test-helpers/api-fixtures/native-story-page-data.mts'
import { buildEmbed, type RawEmbedRow } from './url-embed-types.mts'

function rawRow(overrides: Partial<RawEmbedRow> = {}): RawEmbedRow {
  return {
    rss_feed_item_id: 'rss-item-id',
    source_url: 'https://example.com/episode',
    media_type: 'article',
    video_id: null,
    video_platform: null,
    rss_player_url: null,
    display_embed_kind: null,
    display_provider_key: null,
    display_provider_resource_id: null,
    display_player_url: null,
    display_player_width: null,
    display_player_height: null,
    display_embed_metadata_resolved: false,
    embed_metadata: null,
    meta_tags: null,
    embed_oembed_url: null,
    embed_oembed_resolved_at: null,
    enclosure_url: null,
    crawl_audio_url: null,
    crawl_source_url: null,
    enclosure_type: null,
    duration_seconds: null,
    thumbnail_urls: [],
    title: null,
    description: null,
    provider_name: null,
    markdown: null,
    show_id: null,
    show_title: null,
    show_topic_slug: null,
    show_topic_type: null,
    ...overrides,
  }
}

describe('buildEmbed', () => {
  it('constructs an authorized player from stored RSS video identity', () => {
    expect(
      buildEmbed(
        rawRow({
          media_type: 'video',
          video_id: 'rss-video',
          video_platform: 'youtube',
        }),
      ),
    ).toMatchObject({
      video_id: 'rss-video',
      video_platform: 'youtube',
      player_url: 'https://www.youtube-nocookie.com/embed/rss-video',
    })
  })

  it('keeps RSS video identity when a selected crawl player is unusable', () => {
    for (const crawl of [
      {
        display_provider_key: null,
        display_provider_resource_id: null,
        display_player_url: 'https://www.youtube-nocookie.com/embed/crawl-video',
        expectedPlayerUrl: 'https://www.youtube-nocookie.com/embed/crawl-video',
      },
      {
        display_provider_key: 'vimeo',
        display_provider_resource_id: '999999999',
        display_player_url: 'https://attacker.example/embed/999999999',
        expectedPlayerUrl: 'https://www.youtube-nocookie.com/embed/rss-video',
      },
    ]) {
      expect(
        buildEmbed(
          rawRow({
            media_type: 'video',
            video_id: 'rss-video',
            video_platform: 'youtube',
            rss_player_url: 'https://www.youtube-nocookie.com/embed/rss-video',
            display_embed_kind: 'player',
            display_provider_key: crawl.display_provider_key,
            display_provider_resource_id: crawl.display_provider_resource_id,
            display_player_url: crawl.display_player_url,
          }),
        ),
      ).toMatchObject({
        media_type: 'video',
        video_id: 'rss-video',
        video_platform: 'youtube',
        player_url: crawl.expectedPlayerUrl,
      })
    }
  })

  it('keeps stored RSS audio authoritative over a crawled player', () => {
    const embed = buildEmbed(
      rawRow({
        media_type: 'audio',
        enclosure_url: 'https://cdn.example.com/episode.mp3',
        enclosure_type: 'audio/mpeg',
        display_embed_kind: 'player',
        display_provider_key: 'youtube',
        display_provider_resource_id: 'crawl-video-id',
        display_player_url: 'https://www.youtube-nocookie.com/embed/crawl-video-id',
      }),
    )

    expect(embed).toMatchObject({
      media_type: 'audio',
      enclosure_url: 'https://cdn.example.com/episode.mp3',
      enclosure_type: 'audio/mpeg',
      video_id: null,
      video_platform: null,
      player_url: null,
      player_width: null,
      player_height: null,
    })
  })

  it('allows a crawled player to classify an article as video', () => {
    const embed = buildEmbed(
      rawRow({
        display_embed_kind: 'player',
        display_provider_key: 'youtube',
        display_provider_resource_id: 'crawl-video-id',
        display_player_url: 'https://www.youtube-nocookie.com/embed/crawl-video-id',
      }),
    )

    expect(embed).toMatchObject({
      media_type: 'video',
      video_id: 'crawl-video-id',
      video_platform: 'youtube',
      player_url: 'https://www.youtube-nocookie.com/embed/crawl-video-id',
    })
  })

  it('does not publish arbitrary oEmbed player origins', () => {
    const embed = buildEmbed(
      rawRow({
        display_embed_kind: 'player',
        display_provider_key: 'untrusted-provider',
        display_provider_resource_id: 'resource-id',
        display_player_url: 'https://embed.attacker.example/player/resource-id',
      }),
    )

    expect(embed.player_url).toBeNull()
  })

  it.each([
    'invalid',
    'https://user@www.youtube-nocookie.com/embed/crawl-video-id',
    'https://www.youtube-nocookie.com:443/embed/crawl-video-id',
    'https://player.vimeo.com:8443/video/123456789',
  ])('does not publish player URLs with invalid or decorated authorities: %s', playerUrl => {
    const embed = buildEmbed(
      rawRow({
        display_embed_kind: 'player',
        display_provider_key: 'youtube',
        display_provider_resource_id: 'crawl-video-id',
        display_player_url: playerUrl,
      }),
    )

    expect(embed.player_url).toBeNull()
  })

  it.each([
    'https://www.youtube-nocookie.com/embed/crawl-video-id',
    'https://player.vimeo.com/video/123456789',
  ])('publishes approved normalized player URLs: %s', playerUrl => {
    const embed = buildEmbed(
      rawRow({
        display_embed_kind: 'player',
        display_provider_key: 'youtube',
        display_provider_resource_id: 'crawl-video-id',
        display_player_url: playerUrl,
      }),
    )

    expect(embed.player_url).toBe(playerUrl)
  })
})

describe('PeerTube', () => {
  const id = 'wrEpKc4wSktR52Sa58tjw9'
  const origin = 'https://video.blender.org'
  const row = rawRow({ media_type: 'video', source_url: `${origin}/w/${id}` })
  const expected = {
    video_platform: 'peertube',
    video_id: id,
    player_url: `${origin}/videos/embed/${id}?p2p=0`,
  }
  it('builds a preset from the approved watch link', () => {
    expect(buildEmbed(row)).toMatchObject(expected)
  })
  it('discards crawl parameters and uses the source identity', () => {
    const crawl = {
      ...row,
      display_embed_metadata_resolved: true,
      display_provider_key: 'peertube',
      display_embed_kind: 'player' as const,
      display_player_url: `${origin}/videos/embed/69b8b47f-645a-4440-ba91-ca0fffa663a2?p2p=1&autoplay=1`,
    }
    expect(buildEmbed(crawl)).toMatchObject(expected)
    expect(
      buildEmbed({ ...crawl, source_url: `https://other.example/w/${id}` }).player_url,
    ).toBeNull()
    expect(
      buildEmbed({ ...crawl, display_player_url: `https://other.example/videos/embed/${id}` })
        .player_url,
    ).toBeNull()
  })
  it.each([
    `https://other.example/w/${id}`,
    `http://video.blender.org/w/${id}`,
    `${origin}/w/invalid`,
    `${origin}/w/${id}/extra`,
  ])('rejects %s', source_url => {
    expect(buildEmbed({ ...row, source_url }).player_url).toBeNull()
  })
})

describe('native MP4', () => {
  it('projects only reviewed video/mp4 enclosures', () => {
    const url = 'https://cdn.twit.tv/drops/twit/8/8.mp4'
    const row = rawRow({ media_type: 'video', enclosure_url: url, enclosure_type: 'video/mp4' })
    const [itemId] = nativeStoryFirstPage.item_ids
    const embed = buildEmbed({ ...row, rss_feed_item_id: itemId })
    expect(embed.mp4_url).toBe(url)
    expect(
      validateApiResponseContract('GET:/api/v1/stories/:id', {
        ...nativeStoryFirstPage,
        rss_feed_item_hacker_news_references: {},
        rss_feed_item_embeds: { [itemId]: embed },
      }),
    ).toBeNull()
    expect(buildEmbed({ ...row, enclosure_type: 'audio/mp4' }).mp4_url).toBeUndefined()
    expect(
      buildEmbed({ ...row, enclosure_url: 'https://cdn.twit.tv.example/a.mp4' }).mp4_url,
    ).toBeUndefined()
  })
})
