import { MediaConvertClient } from '@aws-sdk/client-mediaconvert'
import { AWS_DUALSTACK_CLIENT_CONFIG } from '@vouchington/aws/request-handler'
import { AWS_REGION, createResponseBodyBoundAwsRequestHandler } from './config.mts'

let client: MediaConvertClient | undefined

export function getMediaConvertClient() {
  client ??= new MediaConvertClient({
    region: AWS_REGION,
    maxAttempts: 1,
    requestHandler: createResponseBodyBoundAwsRequestHandler(),
    ...AWS_DUALSTACK_CLIENT_CONFIG,
  })
  return client
}
