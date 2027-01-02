import { getMediaConvertClient } from '@modules/aws'
import {
  CreateJobCommand,
  GetJobCommand,
  CancelJobCommand,
  type CreateJobCommandInput,
  type Output,
} from '@aws-sdk/client-mediaconvert'
import { isDeployedEnvironment } from '@ts-shared/deploy-environment'
import type { Probe } from './probe-media.mts'
import { getImagesWorkLimit, imagesWorkConfig } from './work-limits.mts'

export function conversionJob(
  id: string,
  probe: Probe,
  bucket: string,
  role: string,
  frameCaptures = 1,
): CreateJobCommandInput {
  const audio: Output['AudioDescriptions'] = probe.audio
    ? [
        {
          AudioSourceName: 'main',
          CodecSettings: {
            Codec: 'AAC',
            AacSettings: { Bitrate: 128000, CodingMode: 'CODING_MODE_2_0', SampleRate: 48000 },
          },
        },
      ]
    : undefined
  const mp4: Output = {
    ContainerSettings: { Container: 'MP4', Mp4Settings: { MoovPlacement: 'PROGRESSIVE_DOWNLOAD' } },
    AudioDescriptions: audio,
  }
  const outputs: Output[] = audio ? [{ ...mp4, NameModifier: '-audio' }] : []
  if (probe.width && probe.height) {
    const width = probe.width
    const height = probe.height
    for (const edge of [1280, 640]) {
      const scale = Math.min(1, edge / Math.max(width, height))
      const dimensions = {
        Width: 2 * Math.floor((width * scale) / 2),
        Height: 2 * Math.floor((height * scale) / 2),
      }
      outputs.push({
        ...mp4,
        NameModifier: `-${edge}`,
        VideoDescription: {
          ...dimensions,
          CodecSettings: {
            Codec: 'H_264',
            H264Settings: {
              RateControlMode: 'QVBR',
              MaxBitrate: edge === 1280 ? 3500000 : 1200000,
              QualityTuningLevel: 'SINGLE_PASS',
              QvbrSettings: { QvbrQualityLevel: 7 },
            },
          },
        },
      })
      if (edge === 640)
        outputs.push({
          NameModifier: '-poster',
          ContainerSettings: { Container: 'RAW' },
          VideoDescription: {
            ...dimensions,
            CodecSettings: {
              Codec: 'FRAME_CAPTURE',
              FrameCaptureSettings: {
                FramerateNumerator: 1,
                FramerateDenominator: Math.max(1, Math.ceil(probe.seconds / frameCaptures)),
                MaxCaptures: frameCaptures,
                Quality: 85,
              },
            },
          },
        })
    }
  }
  return {
    ClientRequestToken: id,
    Role: role,
    UserMetadata: { upload: id, bucket },
    Settings: {
      Inputs: [
        {
          FileInput: `s3://${bucket}/uploads/${id}`,
          VideoSelector: probe.width ? { Rotate: 'AUTO' } : undefined,
          AudioSelectors: audio ? { main: { DefaultSelection: 'DEFAULT' } } : undefined,
        },
      ],
      OutputGroups: [
        {
          OutputGroupSettings: {
            Type: 'FILE_GROUP_SETTINGS',
            FileGroupSettings: { Destination: `s3://${bucket}/derived/${id}/mobile` },
          },
          Outputs: outputs,
        },
      ],
    },
  }
}

/* no-mistakes: integration=aws */
export async function submitConversion(id: string, probe: Probe) {
  if (!isDeployedEnvironment()) return `local-${id}`
  const bucket = process.env.S3_BUCKET_PRIVATE_MEDIA
  const role = process.env.MEDIA_CONVERT_ROLE
  if (!bucket || !role) throw new Error('Missing conversion configuration')
  await imagesWorkConfig.waitForInitialization()
  const response = await getMediaConvertClient().send(
    new CreateJobCommand(
      conversionJob(id, probe, bucket, role, getImagesWorkLimit('media_moderation_frames')),
    ),
    { abortSignal: AbortSignal.timeout(20000) },
  )
  if (!response.Job?.Id) throw new Error('Missing job id')
  return response.Job.Id
}

/* no-mistakes: integration=aws */
export async function conversionStatus(job: string, cancel: boolean) {
  if (!isDeployedEnvironment()) return cancel ? 'CANCELED' : 'COMPLETE'
  const service = getMediaConvertClient()
  let response
  try {
    response = await service.send(new GetJobCommand({ Id: job }), {
      abortSignal: AbortSignal.timeout(10000),
    })
  } catch (err) {
    // Expired job history allows cleanup. A failed cancellation still needs a fresh lookup.
    if (err instanceof Error && err.name === 'NotFoundException') return 'MISSING'
    throw err
  }
  const { Job } = response
  if (cancel && Job?.Status === 'SUBMITTED')
    await service.send(new CancelJobCommand({ Id: job }), {
      abortSignal: AbortSignal.timeout(10000),
    })
  return Job?.Status
}
