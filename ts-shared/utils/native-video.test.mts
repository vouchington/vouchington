import { describe, it, expect } from 'vitest'
import { approvedMp4 } from './native-video.mts'

describe('approvedMp4', () => {
  it.each(['https://cdn.twit.tv/a.mp4', 'https://twit.cachefly.net/a.mp4?x=1'])(
    'accepts %s',
    url => {
      expect(approvedMp4(url)).toBe(url)
    },
  )
  it.each([
    null,
    'invalid',
    'https://cdn.twit.tv/a.webm',
    'https://viewer:pass@cdn.twit.tv/a.mp4',
    'https://cdn.twit.tv/../a.mp4',
  ])('rejects %s', url => {
    expect(approvedMp4(url)).toBeUndefined()
  })
})
