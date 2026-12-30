import { DynamoDBClient, GetItemCommand, type DynamoDBClientConfig } from '@aws-sdk/client-dynamodb'
import { getImagePlacementDeliveryKey, type PlacementSourcePolicy } from '@ts-shared/url-signing'
import { S3OperationError } from './errors.mts'

const clients = new Map<string, DynamoDBClient>()

function localMediaDelivery(): { dynamoDb?: DynamoDBClientConfig } | undefined {
  return (
    globalThis as typeof globalThis & {
      vouchaLocalMediaDelivery?: { dynamoDb?: DynamoDBClientConfig }
    }
  ).vouchaLocalMediaDelivery
}

export function getMediaDeliveryDynamoDbClient(region: string): DynamoDBClient {
  let client = clients.get(region)
  if (!client) {
    // Use the SDK credential chain in Lambda so execution-role tokens can rotate.
    client = new DynamoDBClient(localMediaDelivery()?.dynamoDb ?? { region })
    clients.set(region, client)
  }
  return client
}

const REGISTRY_LOOKUP_TIMEOUT_MS = 3_000

function isAbortOrTimeoutError(err: unknown): boolean {
  if (!(err instanceof Error)) return false
  return err.name === 'AbortError' || err.name === 'TimeoutError'
}

export async function readMediaDeliveryRegistryItem(
  region: string,
  table: string,
  placement: PlacementSourcePolicy,
  timeoutMs = REGISTRY_LOOKUP_TIMEOUT_MS,
): Promise<{ state?: string; s3Key?: string }> {
  const result = await getMediaDeliveryDynamoDbClient(region).send(
    new GetItemCommand({
      TableName: table,
      Key: { delivery_key: { S: getImagePlacementDeliveryKey(placement) } },
      ConsistentRead: true,
      ProjectionExpression: '#state, s3_key',
      ExpressionAttributeNames: { '#state': 'state' },
    }),
    { abortSignal: AbortSignal.timeout(timeoutMs) },
  )
  return {
    ...(result.Item?.state?.S !== undefined ? { state: result.Item.state.S } : {}),
    ...(result.Item?.s3_key?.S !== undefined ? { s3Key: result.Item.s3_key.S } : {}),
  }
}

/**
 * Resolves the private content-addressed S3 key for a placement tuple from the
 * media delivery registry without exposing content hashes in public URLs.
 */
/* no-mistakes: integration=aws */
export async function resolvePlacementS3Key(
  placement: PlacementSourcePolicy,
  env: NodeJS.ProcessEnv = process.env,
): Promise<string> {
  const table = env.MEDIA_DELIVERY_REGISTRY_TABLE?.trim()
  const region = env.MEDIA_DELIVERY_REGISTRY_REGION?.trim()
  if (!table || !region) {
    throw new S3OperationError('Media delivery registry is not configured', 500)
  }

  let item: { state?: string; s3Key?: string }
  try {
    item = await readMediaDeliveryRegistryItem(region, table, placement)
  } catch (err) {
    if (isAbortOrTimeoutError(err)) {
      throw new S3OperationError('Media delivery registry timed out', 503)
    }
    throw err
  }
  if (!item.s3Key) {
    throw new S3OperationError(`Image not found: ${placement.imageId}`, 404)
  }
  return item.s3Key
}
