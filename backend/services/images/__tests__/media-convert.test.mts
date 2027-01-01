import { describe, it, expect } from 'vitest'
import { fileURLToPath } from 'node:url'
import { probeMedia } from '../probe-media.mts'
import { conversionJob } from '../media-convert.mts'

describe('private media conversion', () => {
  it('distinguishes generic MP4 audio and rejects excessive duration', async () => {
    const path = fileURLToPath(new URL('./fixtures/silent.mp4', import.meta.url))
    expect(await probeMedia(path, 'audio/mp4', 10)).toMatchObject({
      audio: true,
      type: 'audio/mp4',
    })
    expect(await probeMedia(path, 'video/mp4', 10)).toBe('invalid_tracks')
    expect(await probeMedia(path, 'audio/mp4', 0.1)).toBe('too_long')
  })
  it('keeps portrait outputs within the source and encodes single pass', () => {
    const job = conversionJob(
      'upload',
      { type: 'video/mp4', audio: true, width: 720, height: 1080, seconds: 1 },
      'bucket',
      'role',
    )
    const group = job.Settings?.OutputGroups?.[0]
    expect(group?.OutputGroupSettings?.FileGroupSettings?.Destination).toBe(
      's3://bucket/derived/upload/mobile',
    )
    expect(group?.Outputs).toMatchObject([
      { NameModifier: '-audio' },
      {
        VideoDescription: {
          Width: 720,
          Height: 1080,
          CodecSettings: { H264Settings: { QualityTuningLevel: 'SINGLE_PASS' } },
        },
      },
      { VideoDescription: { Width: 426, Height: 640 } },
      { VideoDescription: { CodecSettings: { Codec: 'FRAME_CAPTURE' } } },
    ])
  })
})
