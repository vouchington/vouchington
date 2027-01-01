import type http from 'node:http'
import { assertBackendSessionJwtConfiguration } from '@services/jwt-session/configuration'
import { assertVertexEnvironment } from '@modules/vertex'
import onError from '@modules/on-error'
import { isDeployedEnvironment } from '@ts-shared/deploy-environment'
import { REQUIRED_DEPLOYED_API_INPUTS } from '@ts-shared/env-contract/backend'
import { warmNewsFeedConnections } from '@voucha/api/warm-news-feed-connections'
import { shouldRejectPlaywrightTest } from './boot-guards.mts'

type ApiStartupDeps = {
  waitForVisibilityConfig: () => Promise<void>
  warmDatabaseConnections?: () => Promise<void>
  exitWithFailure: () => void
  flushErrorReporting: () => Promise<void>
  logListening: (port: number) => void
  reportFatalError: (error: Error) => void
}

export function exitAfterErrorReporting(
  flushErrorReporting: () => Promise<void>,
  exitWithFailure: () => void,
): void {
  // Keep both outcomes on one link: adding `.catch` would delay rejection exit by a microtask.
  // oxlint-disable-next-line promise/prefer-catch, promise/catch-or-return
  flushErrorReporting().then(exitWithFailure, exitWithFailure)
}

export async function startApiServer(
  server: http.Server,
  port: number,
  {
    exitWithFailure,
    flushErrorReporting,
    logListening,
    reportFatalError,
    waitForVisibilityConfig,
    warmDatabaseConnections = warmNewsFeedConnections,
  }: ApiStartupDeps,
): Promise<void> {
  function handleServerStartupError(error: Error) {
    reportFatalError(error)
    exitAfterErrorReporting(flushErrorReporting, exitWithFailure)
  }

  try {
    // ECS metadata still identifies the task if both deployment markers were omitted.
    if (isDeployedEnvironment() || process.env.ECS_CONTAINER_METADATA_URI_V4) {
      for (const name of REQUIRED_DEPLOYED_API_INPUTS) {
        if (!process.env[name]?.trim()) throw new Error(`${name} must be configured`)
      }
    }
    await assertBackendSessionJwtConfiguration()
    if (isDeployedEnvironment()) assertVertexEnvironment()
    await waitForVisibilityConfig()
    if (shouldRejectPlaywrightTest())
      throw new Error('PLAYWRIGHT_TEST must not be enabled in a deployed environment')
  } catch (err) {
    handleServerStartupError(err as Error)
    return
  }

  // A cold database connection only makes requests slow, so a failed warm-up does not stop startup.
  if (isDeployedEnvironment()) await warmDatabaseConnections().catch(onError)

  server.once('error', handleServerStartupError)
  // IPv6-only ECS tasks (#7987) have no IPv4 address on the task ENI. Binding '::' with the
  // default net.ipv6.bindv6only=0 accepts both IPv6 and IPv4-mapped loopback/ALB connections.
  server.listen(port, '::', () => {
    server.off('error', handleServerStartupError)
    logListening(port)
  })
}
