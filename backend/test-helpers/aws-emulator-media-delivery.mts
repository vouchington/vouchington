import {
  CreateTableCommand,
  DynamoDBClient,
  waitUntilTableExists,
  type DynamoDBClientConfig,
} from '@aws-sdk/client-dynamodb'
import {
  CloudFrontClient,
  CreateDistributionCommand,
  type DistributionConfig,
} from '@aws-sdk/client-cloudfront'
import type { AwsEmulatorConnection } from '@vouchington/aws/testing'

/** The DynamoDB table the edge viewer-request function reads; Lambda@Edge runs in us-east-1. */
export const MEDIA_DELIVERY_REGISTRY_TEST_TABLE = 'test-media-delivery-registry'
export const MEDIA_DELIVERY_REGISTRY_TEST_REGION = 'us-east-1'
/** CloudFront assigns the distribution id, so workers find it again by this comment. */
export const MEDIA_DELIVERY_DISTRIBUTION_COMMENT = 'voucha-test-media-delivery'

/** The one distribution shape global setup and tests that own a distribution both create. */
export function mediaDeliveryDistributionConfig(
  callerReference: string,
  comment: string,
): DistributionConfig {
  return {
    CallerReference: callerReference,
    Comment: comment,
    Enabled: true,
    Origins: {
      Quantity: 1,
      Items: [
        {
          Id: 'origin',
          DomainName: 'media.example.com',
          CustomOriginConfig: { HTTPPort: 80, HTTPSPort: 443, OriginProtocolPolicy: 'https-only' },
        },
      ],
    },
    DefaultCacheBehavior: {
      TargetOriginId: 'origin',
      ViewerProtocolPolicy: 'allow-all',
      // The AWS-managed CachingOptimized policy.
      CachePolicyId: '658327ea-f89d-4fab-a63d-7e88639e58f6',
    },
  }
}

type MediaDeliveryEdgeOptions = {
  tableName: string
  distributionComment: string
  /** Set by a process that has not trusted the emulator certificate globally. */
  requestHandler?: DynamoDBClientConfig['requestHandler']
  abortSignal?: AbortSignal
}

/**
 * Creates the one media-delivery registry table and CloudFront distribution the application reads
 * from the environment, for tests and local development. Returns the distribution id.
 * Tests isolate their records with unique delivery keys, never shared cleanup.
 */
export async function provisionMediaDeliveryEdge(
  emulator: AwsEmulatorConnection,
  { tableName, distributionComment, requestHandler, abortSignal }: MediaDeliveryEdgeOptions,
): Promise<string> {
  const connection = {
    endpoint: emulator.endpoint,
    credentials: {
      accessKeyId: emulator.accessKeyId,
      secretAccessKey: emulator.secretAccessKey,
    },
    ...(requestHandler && { requestHandler }),
  }
  const dynamo = new DynamoDBClient({ ...connection, region: MEDIA_DELIVERY_REGISTRY_TEST_REGION })
  const cloudFront = new CloudFrontClient({ ...connection, region: emulator.region })
  try {
    await dynamo.send(
      new CreateTableCommand({
        TableName: tableName,
        BillingMode: 'PAY_PER_REQUEST',
        AttributeDefinitions: [{ AttributeName: 'delivery_key', AttributeType: 'S' }],
        KeySchema: [{ AttributeName: 'delivery_key', KeyType: 'HASH' }],
      }),
      { abortSignal },
    )
    const [, { Distribution }] = await Promise.all([
      // CreateTable returns before the table accepts writes.
      waitUntilTableExists(
        { client: dynamo, maxWaitTime: 30, abortSignal },
        { TableName: tableName },
      ),
      cloudFront.send(
        new CreateDistributionCommand({
          DistributionConfig: mediaDeliveryDistributionConfig(
            distributionComment,
            distributionComment,
          ),
        }),
        { abortSignal },
      ),
    ])
    if (!Distribution?.Id) throw new Error('AWS Emulator created a distribution without an id')
    return Distribution.Id
  } finally {
    dynamo.destroy()
    cloudFront.destroy()
  }
}
