import { GetItemCommand } from '@aws-sdk/client-dynamodb'
import {
  getImagePlacementDeliveryKey,
  parseMediaDeliveryEdgeEnforcementMode,
  type PlacementSourcePolicy,
} from '@ts-shared/url-signing'
import { getMediaDeliveryDynamoDbClient } from '../delivery-registry.mts'
import { MAX_OG_DEPENDENCIES } from './params.mts'

type DependencyAuthorization = 'allow' | 'withheld' | 'unknown'

export type OgDependencyAuthorizationResult = {
  states: readonly DependencyAuthorization[]
  s3Keys?: readonly (string | undefined)[]
  cacheable: boolean
}

/** Reads current placement authority on an OG cache miss. */
/* no-mistakes: integration=aws */
export async function authorizeOgDependencies(
  dependencies: readonly PlacementSourcePolicy[],
  env: NodeJS.ProcessEnv = process.env,
): Promise<OgDependencyAuthorizationResult> {
  if (dependencies.length === 0) return { states: [], cacheable: true }
  const unknown = (): DependencyAuthorization[] => dependencies.map(() => 'unknown')
  if (dependencies.length > MAX_OG_DEPENDENCIES) {
    return { states: unknown(), cacheable: false }
  }
  if (parseMediaDeliveryEdgeEnforcementMode(env) !== 'enforce') {
    return { states: unknown(), cacheable: true }
  }
  const table = env.MEDIA_DELIVERY_REGISTRY_TABLE?.trim()
  const region = env.MEDIA_DELIVERY_REGISTRY_REGION?.trim()
  if (!table || !region) return { states: unknown(), cacheable: false }

  try {
    const client = getMediaDeliveryDynamoDbClient(region)
    const entries = await Promise.all(
      dependencies.map(async dependency => {
        const result = await client.send(
          new GetItemCommand({
            TableName: table,
            Key: { delivery_key: { S: getImagePlacementDeliveryKey(dependency) } },
            ConsistentRead: true,
            ProjectionExpression: '#state, s3_key',
            ExpressionAttributeNames: { '#state': 'state' },
          }),
        )
        const state = result.Item?.state?.S
        const resolvedState: DependencyAuthorization =
          state === 'allow' || state === 'withheld' ? state : 'unknown'
        return { state: resolvedState, s3Key: result.Item?.s3_key?.S }
      }),
    )
    const s3Keys = entries.map(entry => entry.s3Key)
    return {
      states: entries.map(entry => entry.state),
      ...(s3Keys.some(key => key !== undefined) ? { s3Keys } : {}),
      cacheable: true,
    }
  } catch {
    return { states: unknown(), cacheable: false }
  }
}
