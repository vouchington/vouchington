import { describe, expect, it } from 'vitest'
import {
  isYouTubeChannelPageUrl,
  resolveDirectYouTubeChannelFeedUrl,
} from './youtube-channel-url.mts'

describe('resolveDirectYouTubeChannelFeedUrl', () => {
  it.each([
    [
      'https://www.youtube.com/channel/UCLA_DiR1FfKNvjuUpBHmylQ',
      'https://www.youtube.com/feeds/videos.xml?channel_id=UCLA_DiR1FfKNvjuUpBHmylQ',
    ],
    [
      'https://youtube.com/channel/UC4w1YQAJMWOz4qtxinq55LQ/',
      'https://www.youtube.com/feeds/videos.xml?channel_id=UC4w1YQAJMWOz4qtxinq55LQ',
    ],
    [
      'https://m.youtube.com/channel/UC4w1YQAJMWOz4qtxinq55LQ/videos',
      'https://www.youtube.com/feeds/videos.xml?channel_id=UC4w1YQAJMWOz4qtxinq55LQ',
    ],
    [
      'http://www.youtube.com/channel/UC4w1YQAJMWOz4qtxinq55LQ/featured?app=desktop',
      'https://www.youtube.com/feeds/videos.xml?channel_id=UC4w1YQAJMWOz4qtxinq55LQ',
    ],
  ])('resolves %s directly to %s', (input, expected) => {
    expect(resolveDirectYouTubeChannelFeedUrl(input)).toBe(expected)
  })

  it.each([
    'https://www.youtube.com/@NASA',
    'https://www.youtube.com/c/NASA',
    'https://www.youtube.com/user/NASAtelevision',
    'https://www.youtube.com/feeds/videos.xml?channel_id=UCLA_DiR1FfKNvjuUpBHmylQ',
    'https://www.youtube.com/watch?v=abc123',
    'https://www.youtube.com/channel/not-a-uc-id',
    'https://www.youtube.com/channel/UCLA_DiR1FfKNvjuUpBHmylQ/unknown-tab',
    'https://www.youtube.com/channel/UCLA_DiR1FfKNvjuUpBHmylQ/videos/extra',
    'https://notyoutube.com/channel/UCLA_DiR1FfKNvjuUpBHmylQ',
    'https://www.youtube.com:8443/channel/UCLA_DiR1FfKNvjuUpBHmylQ',
    'ftp://www.youtube.com/channel/UCLA_DiR1FfKNvjuUpBHmylQ',
    'not-a-url',
  ])('returns null for %s', input => {
    expect(resolveDirectYouTubeChannelFeedUrl(input)).toBeNull()
  })
})

describe('isYouTubeChannelPageUrl', () => {
  it.each([
    'https://www.youtube.com/@NASA',
    'https://youtube.com/@NASA/',
    'https://m.youtube.com/@NASA/videos',
    'https://www.youtube.com/@%D0%BF%D1%80%D0%B8%D0%B2%D0%B5%D1%82?app=desktop',
    'https://www.youtube.com/c/NASA',
    'https://www.youtube.com/c/NASA/featured',
    'https://www.youtube.com/user/NASAtelevision',
    'https://www.youtube.com/user/NASAtelevision/videos',
  ])('matches %s', input => {
    expect(isYouTubeChannelPageUrl(input)).toBe(true)
  })

  it.each([
    'https://www.youtube.com/channel/UCLA_DiR1FfKNvjuUpBHmylQ',
    'https://www.youtube.com/feeds/videos.xml?channel_id=UCLA_DiR1FfKNvjuUpBHmylQ',
    'https://www.youtube.com/watch?v=abc123',
    'https://www.youtube.com/shorts/abc123',
    'https://www.youtube.com/playlist?list=PL123',
    'https://www.youtube.com/@',
    'https://www.youtube.com/@NASA/unknown-tab',
    'https://www.youtube.com/@NASA/videos/extra',
    'https://www.youtube.com/c/',
    'https://www.youtube.com/user/',
    'https://www.youtube.com/c/NASA/videos/extra',
    'https://example.com/@NASA',
    'https://www.youtube.com:8443/@NASA',
    'ftp://www.youtube.com/@NASA',
    'not-a-url',
  ])('does not match %s', input => {
    expect(isYouTubeChannelPageUrl(input)).toBe(false)
  })
})
