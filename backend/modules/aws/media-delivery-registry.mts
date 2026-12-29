import {
  CreateInvalidationCommand,
  CloudFrontClient,
  type CloudFrontClientConfig,
  type CreateInvalidationCommandOutput,
} from '@aws-sdk/client-cloudfront'
import {
  DynamoDBClient,
  PutItemCommand,
  type DynamoDBClientConfig,
  type PutItemCommandOutput,
} from '@aws-sdk/client-dynamodb'
import { randomUUID } from 'node:crypto'
import { parseMediaDeliveryEdgeEnforcementMode } from '@ts-shared/url-signing'
import { AWS_DUALSTACK_CLIENT_CONFIG } from '@vouchington/aws/request-handler'
import { AWS_REGION, createResponseBodyBoundAwsRequestHandler } from './config.mts'

export type MediaDeliveryRegistryState = 'allow' | 'withheld'

export type MediaDeliveryRegistryRecord = {
  deliveryKey: string
  state: MediaDeliveryRegistryState
  generation: string
  s3Key?: string | null
}

// Only the local emulator preload sets this; deployed processes use the SDK default chain.
function localMediaDelivery() {
  return (
    globalThis as typeof globalThis & {
      vouchaLocalMediaDelivery?: {
        dynamoDb: DynamoDBClientConfig
        cloudFront: CloudFrontClientConfig
      }
    }
  ).vouchaLocalMediaDelivery
}

let cloudFrontClient: CloudFrontClient | undefined
let dynamoDbClient: DynamoDBClient | undefined
let dynamoDbClientRegion: string | undefined

/** Writes the exact delivery tuple that the viewer-request edge function authorizes. */
/* no-mistakes: integration=aws */
export async function putMediaDeliveryRegistryRecord(
  record: MediaDeliveryRegistryRecord,
  env: NodeJS.ProcessEnv = process.env,
): Promise<PutItemCommandOutput> {
  const tableName = getRequiredMediaDeliveryEnvironment('MEDIA_DELIVERY_REGISTRY_TABLE', env)
  return getDynamoDbClient(getMediaDeliveryRegistryRegion(env)).send(
    new PutItemCommand({
      TableName: tableName,
      Item: {
        delivery_key: { S: record.deliveryKey },
        state: { S: record.state },
        generation: { N: record.generation },
        ...(record.s3Key ? { s3_key: { S: record.s3Key } } : {}),
      },
      ConditionExpression:
        'attribute_not_exists(delivery_key) OR #generation < :generation OR (#generation = :generation AND #state = :state)',
      ExpressionAttributeNames: { '#generation': 'generation', '#state': 'state' },
      ExpressionAttributeValues: {
        ':generation': { N: record.generation },
        ':state': { S: record.state },
      },
    }),
    { abortSignal: AbortSignal.timeout(120_000) },
  )
}

/** Removes stale cached objects after the DynamoDB edge authority has already changed. */
/* no-mistakes: integration=aws */
export async function invalidateMediaDeliveryPath(
  path: string,
  env: NodeJS.ProcessEnv = process.env,
): Promise<CreateInvalidationCommandOutput> {
  const distributionId = getRequiredMediaDeliveryEnvironment(
    'MEDIA_DELIVERY_CLOUDFRONT_DISTRIBUTION_ID',
    env,
  )
  return getCloudFrontClient().send(
    new CreateInvalidationCommand({
      DistributionId: distributionId,
      InvalidationBatch: {
        CallerReference: `media-delivery:${randomUUID()}`,
        Paths: { Quantity: 1, Items: [path] },
      },
    }),
    { abortSignal: AbortSignal.timeout(120_000) },
  )
}

export function getMediaDeliveryEdgeEnforcementMode(
  env: NodeJS.ProcessEnv = process.env,
): 'off' | 'report' | 'enforce' {
  const mode = parseMediaDeliveryEdgeEnforcementMode(env)
  if (mode !== 'off' && !isMediaDeliveryRegistryPublicationEnabled(env)) {
    throw new Error('Media delivery report and enforcement require registry publication')
  }
  return mode
}

export function isMediaDeliveryRegistryPublicationEnabled(
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  if (env.MEDIA_DELIVERY_REGISTRY_PUBLICATION_ENABLED !== 'true') return false
  getRequiredMediaDeliveryEnvironment('MEDIA_DELIVERY_REGISTRY_TABLE', env)
  getRequiredMediaDeliveryEnvironment('MEDIA_DELIVERY_REGISTRY_REGION', env)
  getRequiredMediaDeliveryEnvironment('MEDIA_DELIVERY_CLOUDFRONT_DISTRIBUTION_ID', env)
  return true
}

export function assertMediaDeliveryLegalEnforcementEnabled(
  env: NodeJS.ProcessEnv = process.env,
): void {
  if (
    getMediaDeliveryEdgeEnforcementMode(env) !== 'enforce' ||
    !isMediaDeliveryRegistryPublicationEnabled(env)
  ) {
    throw new Error(
      'Media delivery enforcement requires both registry publication and edge enforcement',
    )
  }
}

/** Lambda@Edge executes in us-east-1, so its DynamoDB authority is intentionally regional. */
export function getMediaDeliveryRegistryRegion(env: NodeJS.ProcessEnv = process.env): string {
  return getRequiredMediaDeliveryEnvironment('MEDIA_DELIVERY_REGISTRY_REGION', env)
}

function getRequiredMediaDeliveryEnvironment(name: string, env: NodeJS.ProcessEnv): string {
  const value = env[name]?.trim()
  if (value) return value
  throw new Error(`Missing ${name} for media delivery edge enforcement`)
}

function getDynamoDbClient(region: string): DynamoDBClient {
  if (dynamoDbClient && dynamoDbClientRegion === region) return dynamoDbClient
  dynamoDbClient = new DynamoDBClient(
    localMediaDelivery()?.dynamoDb ?? {
      region,
      requestHandler: createResponseBodyBoundAwsRequestHandler(),
      ...AWS_DUALSTACK_CLIENT_CONFIG,
    },
  )
  dynamoDbClientRegion = region
  return dynamoDbClient
}

function getCloudFrontClient(): CloudFrontClient {
  cloudFrontClient ??= new CloudFrontClient(
    localMediaDelivery()?.cloudFront ?? {
      region: AWS_REGION,
      requestHandler: createResponseBodyBoundAwsRequestHandler(),
      ...AWS_DUALSTACK_CLIENT_CONFIG,
    },
  )
  return cloudFrontClient
}
