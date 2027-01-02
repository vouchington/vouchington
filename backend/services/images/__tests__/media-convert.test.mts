import { describe, it, expect, vi, afterEach } from 'vitest'
import { fileURLToPath } from 'node:url'
import { probeMedia } from '../probe-media.mts'
import { inspectMedia } from '../probe-child.mts'
import {
  MediaConvertClient,
  CancelJobCommand,
  CreateJobCommand,
} from '@aws-sdk/client-mediaconvert'
import { conversionJob, submitConversion, conversionStatus } from '../media-convert.mts'

describe('private media conversion', () => {
  it('distinguishes generic MP4 audio and rejects excessive duration', async () => {
    const path = fileURLToPath(new URL('../fixtures/silent.mp4', import.meta.url))
    expect(await probeMedia(path, 'audio/mp4', 10)).toMatchObject({
      audio: true,
      type: 'audio/mp4',
    })
    expect(await probeMedia(path, 'video/mp4', 10)).toBe('invalid_tracks')
    expect(await probeMedia(path, 'audio/mp4', 0.1)).toBe('too_long')
  })
  it('rejects videos whose phone output would fall below 32 pixels', async () => {
    const path = fileURLToPath(new URL('../fixtures/wide.mp4', import.meta.url))
    expect(await probeMedia(path, 'video/mp4', 10)).toBe('invalid_dimensions')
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
      {
        VideoDescription: {
          CodecSettings: { Codec: 'FRAME_CAPTURE', FrameCaptureSettings: { MaxCaptures: 1 } },
        },
      },
    ])
    const sampled = conversionJob(
      'upload',
      { type: 'video/mp4', audio: true, width: 720, height: 1080, seconds: 9 },
      'bucket',
      'role',
      3,
    )
    expect(sampled.Settings?.OutputGroups?.[0]?.Outputs?.at(-1)).toMatchObject({
      VideoDescription: {
        CodecSettings: {
          FrameCaptureSettings: { FramerateDenominator: 3, MaxCaptures: 3 },
        },
      },
    })
  })
})

describe('provider boundary', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
  })
  it('submits one stable request and cancels queued jobs through the SDK', async () => {
    const sdk: { send(command: CreateJobCommand): Promise<unknown> } = MediaConvertClient.prototype
    const send = vi.spyOn(sdk, 'send').mockRejectedValue(new Error('Unexpected call'))
    send
      .mockResolvedValueOnce({ Job: { Id: 'job' } })
      .mockResolvedValueOnce({ Job: { Status: 'SUBMITTED' } })
      .mockResolvedValueOnce({})
    vi.stubEnv('ENVIRONMENT', 'staging')
    vi.stubEnv('S3_BUCKET_PRIVATE_MEDIA', 'private')
    vi.stubEnv('MEDIA_CONVERT_ROLE', 'role')
    expect(await submitConversion('upload', { type: 'audio/mp4', seconds: 1, audio: true })).toBe(
      'job',
    )
    expect(send.mock.calls[0]?.[0]).toBeInstanceOf(CreateJobCommand)
    expect(send.mock.calls[0]?.[0]).toMatchObject({
      input: { ClientRequestToken: 'upload', Role: 'role' },
    })
    expect(await conversionStatus('job', true)).toBe('SUBMITTED')
    expect(send.mock.contexts[1]).toBe(send.mock.contexts[0])
    expect(send.mock.calls[2]?.[0]).toBeInstanceOf(CancelJobCommand)
  })
  it.each([
    ['portrait.mov', 'video/quicktime'],
    ['portrait.mp4', 'video/mp4'],
    ['silent.mp3', 'audio/mpeg'],
    ['silent.mp4', 'audio/mp4'],
    ['silent.wav', 'audio/wav'],
  ])('extracts tracks from %s', async (file, type) => {
    const path = fileURLToPath(new URL(`../fixtures/${file}`, import.meta.url))
    expect(await inspectMedia(path)).toMatchObject({
      type,
      audio: true,
      seconds: expect.any(Number),
    })
  })
  it('fails closed when the child cannot read the input', async () => {
    const path = fileURLToPath(new URL('../fixtures/missing', import.meta.url))
    await expect(probeMedia(path, 'audio/mp4', 10)).rejects.toMatchObject({ reason: 'exit' })
  })
})
