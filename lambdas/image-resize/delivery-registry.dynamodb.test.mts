import { randomUUID } from 'node:crypto'
import { beforeAll, describe, expect, it } from 'vitest'
import { getImagePlacementDeliveryKey } from '@ts-shared/url-signing'
import { createOwnedDynamoDbTable, putDynamoDbItem } from '../test-helpers/owned-dynamodb-table.mts'
import { resolvePlacementS3Key } from './delivery-registry.mts'
import { S3OperationError } from './errors.mts'

let registryTable: string

function newPlacement() {
  return { placementId: randomUUID(), revision: 1, imageId: randomUUID() }
}

describe('resolvePlacementS3Key (DynamoDB emulator)', () => {
  // no-mistakes-timeout-reason: the emulator takes about three seconds to make a table ACTIVE
  beforeAll(async () => {
    registryTable = await createOwnedDynamoDbTable('delivery-registry-s3-key', 'delivery_key')
  }, 30_000)

  it('returns the stored s3_key for an existing placement record', async () => {
    const placement = newPlacement()
    const expectedKey = `${'a'.repeat(64)}-${placement.imageId}`
    await putDynamoDbItem(registryTable, {
      delivery_key: { S: getImagePlacementDeliveryKey(placement) },
      state: { S: 'allow' },
      s3_key: { S: expectedKey },
    })

    const resolved = await resolvePlacementS3Key(placement, {
      MEDIA_DELIVERY_REGISTRY_TABLE: registryTable,
      MEDIA_DELIVERY_REGISTRY_REGION: 'us-west-2',
    })
    expect(resolved).toBe(expectedKey)
  })

  it('throws 404 when the placement record is missing', async () => {
    const placement = newPlacement()
    await expect(
      resolvePlacementS3Key(placement, {
        MEDIA_DELIVERY_REGISTRY_TABLE: registryTable,
        MEDIA_DELIVERY_REGISTRY_REGION: 'us-west-2',
      }),
    ).rejects.toSatisfy(
      (err: unknown) =>
        err instanceof S3OperationError &&
        err.statusCode === 404 &&
        err.message === `Image not found: ${placement.imageId}`,
    )
  })

  it('throws 404 when the placement record has no s3_key', async () => {
    const placement = newPlacement()
    await putDynamoDbItem(registryTable, {
      delivery_key: { S: getImagePlacementDeliveryKey(placement) },
      state: { S: 'allow' },
    })

    await expect(
      resolvePlacementS3Key(placement, {
        MEDIA_DELIVERY_REGISTRY_TABLE: registryTable,
        MEDIA_DELIVERY_REGISTRY_REGION: 'us-west-2',
      }),
    ).rejects.toSatisfy(
      (err: unknown) =>
        err instanceof S3OperationError &&
        err.statusCode === 404 &&
        err.message === `Image not found: ${placement.imageId}`,
    )
  })
})
