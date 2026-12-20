import { describe, it, expect } from 'vitest'
import { peerTubePlayerUrl } from './peertube.mts'

describe('peerTubePlayerUrl', () => {
  const origin = 'https://video.blender.org'
  const short = 'wrEpKc4wSktR52Sa58tjw9'
  it.each([short, '69b8b47f-645a-4440-ba91-ca0fffa663a2'])('disables peers for %s', id => {
    expect(peerTubePlayerUrl(origin, id)).toBe(`${origin}/videos/embed/${id}?p2p=0`)
  })
  it('requires an approved origin and a complete ID', () => {
    expect(peerTubePlayerUrl('https://other.example', short)).toBeNull()
    expect(peerTubePlayerUrl(origin, `${short}?p2p=1`)).toBeNull()
  })
})
