import {
  getDeployEnvironment,
  isProductionEnvironment,
  type DeployEnvironmentSource,
} from '@ts-shared/deploy-environment'
import {
  upsertScheduledJobManifest as upsertSharedManifest,
  type ScheduledJobQueue,
} from '@vouchington/worker-runtime/schedule-manifest'
import type { ScheduledJobManifest } from './types.mts'

export async function upsertScheduledJobManifest(
  queue: ScheduledJobQueue,
  manifest: ScheduledJobManifest,
  // `env` lets tests pin ENVIRONMENT/NODE_ENV per call instead of mutating the ambient
  // process.env, which leaks across parallel Vitest files.
  options: {
    nodeEnv?: string
    env?: DeployEnvironmentSource
  } = {},
): Promise<void> {
  // IS_PRODUCTION (not raw NODE_ENV, which ECS also sets to 'production' on staging):
  // options.nodeEnv remains a full override for tests; the real runtime path defers to
  // ENVIRONMENT via isProductionEnvironment() so 'production'-only jobs stay off staging.
  const isProduction =
    options.nodeEnv === undefined
      ? isProductionEnvironment(options.env)
      : options.nodeEnv === 'production'
  const isDeployed =
    options.nodeEnv === undefined
      ? ['production', 'staging'].includes(getDeployEnvironment(options.env))
      : ['production', 'staging'].includes(options.nodeEnv)
  await upsertSharedManifest(queue, manifest, {
    include: job =>
      (job.environment !== 'production' && job.environment !== 'deployed') ||
      (job.environment === 'production' && isProduction) ||
      (job.environment === 'deployed' && isDeployed),
  })
}
