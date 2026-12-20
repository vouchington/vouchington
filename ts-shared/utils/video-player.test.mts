import { describe, expect, it } from 'vitest'
import { authorizedPlayerUrl, crawlPlayback, videoPlayer } from './video-player.mts'

describe('video playback authorization', () => {
  const peerTube = 'https://video.blender.org/videos/embed/wrEpKc4wSktR52Sa58tjw9'
  it.each([
    ['youtube', 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ'],
    ['vimeo', 'https://player.vimeo.com/video/123456789'],
  ])('allows %s in the crawl and iframe', (platform, url) => {
    expect(crawlPlayback({ provider: { key: platform }, player: { url } })).toBe('direct')
    expect(authorizedPlayerUrl(platform, url)).toBe(url)
    expect(authorizedPlayerUrl('peertube', url)).toBeUndefined()
  })

  it.each([undefined, 'vimeo'])('rejects a YouTube player with provider key %s', key => {
    const url = 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ'
    expect(crawlPlayback({ provider: { key }, player: { url } })).toBeNull()
    expect(authorizedPlayerUrl(key, url)).toBeUndefined()
  })

  it('requires the PeerTube provider and the rebuilt URL with peers disabled', () => {
    const url = `${peerTube}?p2p=1`
    const safe = `${peerTube}?p2p=0`
    expect(crawlPlayback({ provider: { key: 'peertube' }, player: { url } })).toBe('peertube')
    expect(crawlPlayback({ player: { url } })).toBeNull()
    expect(authorizedPlayerUrl('peertube', url)).toBeUndefined()
    expect(authorizedPlayerUrl('peertube', safe)).toBe(safe)
  })

  it.each([
    null,
    'invalid',
    'https://player.vimeo.com:443/video/1',
    'https://other.example/embed/1',
  ])('rejects %s', url => {
    expect(videoPlayer(url)).toBeNull()
    expect(crawlPlayback({ player: { url } })).toBeNull()
  })

  it('rejects missing and malformed crawl players', () => {
    expect(crawlPlayback(null)).toBeNull()
    expect(crawlPlayback({ player: {} })).toBeNull()
  })
})
