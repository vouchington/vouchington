import { isUUID } from '@modules/utils/ids'
import { recordSqsConsumerConfigMissing } from '@modules/on-error'
import { SQSClient } from '@modules/aws'
import {
  createSqsClientPort,
  createSqsConsumer,
  type SqsMessage,
} from '@vouchington/worker-runtime/sqs'
import { recordConversion } from '@services/images/process-media-upload'
import { dispatchMediaUpload } from '@services/images/media-uploads'

export async function handleMediaEvent(message: SqsMessage) {
  const event: {
    source?: string
    'detail-type'?: string
    detail?: { userMetadata?: { bucket?: string; upload?: string }; status: string; jobId: string }
  } = JSON.parse(message.body)
  const detail = event?.detail
  const id = detail?.userMetadata?.upload
  if (
    event?.source !== 'aws.mediaconvert' ||
    event['detail-type'] !== 'MediaConvert Job State Change' ||
    !process.env.S3_BUCKET_PRIVATE_MEDIA ||
    detail?.userMetadata?.bucket !== process.env.S3_BUCKET_PRIVATE_MEDIA ||
    typeof id !== 'string' ||
    !isUUID(id) ||
    typeof detail.jobId !== 'string' ||
    !detail.jobId ||
    !['COMPLETE', 'ERROR', 'CANCELED'].includes(detail.status)
  )
    throw new Error('Invalid conversion event')
  if (await recordConversion(id, detail.jobId)) await dispatchMediaUpload(id)
}
export async function loadMediaEventsSqs() {
  const url = process.env.MEDIA_EVENTS_SQS_QUEUE_URL
  if (!url) {
    recordSqsConsumerConfigMissing('media-events-sqs', 'MEDIA_EVENTS_SQS_QUEUE_URL')
    return null
  }
  return createSqsConsumer({
    name: 'media-events-sqs',
    handleMessage: handleMediaEvent,
    port: createSqsClientPort(SQSClient, url),
  })
}
