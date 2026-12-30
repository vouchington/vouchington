import {
  parseMediaDeliveryEdgeEnforcementMode,
  type PlacementSourcePolicy,
} from '@ts-shared/url-signing'
import { readMediaDeliveryRegistryItem } from '../delivery-registry.mts'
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
    const entries = await Promise.all(
      dependencies.map(async dependency => {
        const item = await readMediaDeliveryRegistryItem(region, table, dependency)
        const resolvedState: DependencyAuthorization =
          item.state === 'allow' || item.state === 'withheld' ? item.state : 'unknown'
        return { state: resolvedState, s3Key: item.s3Key }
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
