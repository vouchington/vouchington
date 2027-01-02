// Fail-closed Sentry gating for deployed environments. CI uses a separate loopback-only DSN.

import { logger } from './logger.mts'

export type SentryDeployedEnvironment = 'staging' | 'production'

const DEPLOYED_ENVIRONMENTS: ReadonlySet<string> = new Set<SentryDeployedEnvironment>([
  'staging',
  'production',
])

export interface ResolveSentryEnablementInput {
  environment: string | undefined
}

export interface SentryEnablement {
  enabled: boolean
  environment: string | undefined
}

export interface SentryDsnConfig {
  dsn: string
  envelopeUrl: string
  origin: string
  projectId: string
}

// This message intentionally contains no configured value. It is emitted at most once by each
// runtime isolate when a deployed environment cannot initialize Sentry.
export const SENTRY_CONFIGURATION_WARNING =
  'Sentry is disabled because its required DSN configuration is missing or invalid.'

/**
 * Parse a Sentry DSN without coupling application code to a particular Sentry organization,
 * project, or ingest host. The returned URL is canonical so the Worker tunnel can compare an
 * envelope DSN against the configured values without accepting lookalike URL spellings.
 */
export function getSentryDsnConfig(raw: string | undefined): SentryDsnConfig | undefined {
  const value = raw?.trim()
  if (!value) return undefined

  try {
    const url = new URL(value)
    const pathSegments = url.pathname.split('/').filter(Boolean)
    const projectId = pathSegments.at(-1)
    if (
      url.protocol !== 'https:' ||
      !url.hostname ||
      !url.username ||
      !/^[A-Za-z0-9_]+$/.test(url.username) ||
      url.password ||
      url.search ||
      url.hash ||
      !projectId ||
      !/^\d+$/.test(projectId)
    ) {
      return undefined
    }

    const prefix = pathSegments.slice(0, -1).join('/')
    const canonicalPath = `/${prefix ? `${prefix}/` : ''}${projectId}`
    if (url.pathname !== canonicalPath) return undefined
    return {
      dsn: url.toString(),
      envelopeUrl: new URL(
        `/${prefix ? `${prefix}/` : ''}api/${projectId}/envelope/`,
        url.origin,
      ).toString(),
      origin: url.origin,
      projectId,
    }
  } catch {
    return undefined
  }
}

export function resolveSentryEnablement({
  environment,
}: ResolveSentryEnablementInput): SentryEnablement {
  const isDeployedEnvironment =
    environment !== undefined && DEPLOYED_ENVIRONMENTS.has(environment.toLowerCase())
  return { enabled: isDeployedEnvironment, environment }
}

export function getSentryCiDsn(
  raw: string | undefined,
  environment: string | undefined,
): string | undefined {
  if (resolveSentryEnablement({ environment }).enabled) return undefined
  const match = /^http:\/\/vouchaci@127\.0\.0\.1:([1-9]\d{0,4})\/1$/.exec(raw ?? '')
  return match && match[0] === raw && Number(match[1]) <= 65_535 ? raw : undefined
}

export function getSentryRuntimeDsn(
  raw: string | undefined,
  environment: string | undefined,
): string | undefined {
  return getSentryCiDsn(raw, environment) ?? getSentryDsnConfig(raw)?.dsn
}

let sentryConfigurationInvalidLogged = false

export function warnSentryConfigurationInvalidOnce(): void {
  if (sentryConfigurationInvalidLogged) return
  logger.warn(SENTRY_CONFIGURATION_WARNING)
  sentryConfigurationInvalidLogged = true
}
