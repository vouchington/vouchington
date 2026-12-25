import { Buffer } from 'node:buffer'
import {
  DEFAULT_FEATURE_FLAG_COOKIE_MAX_LENGTH,
  extractBooleanFeatureFlags,
  parseFeatureFlagCookieMaxLength,
  parseFeatureFlagCookie as parseSharedFeatureFlagCookie,
  type FeatureFlagCookieCodec,
  type FeatureFlagCookieOptions,
  type FeatureFlags,
} from '@vouchington/utils/feature-flags'
import { featureFlagsConfig } from './config.mts'

export type { FeatureFlags } from '@vouchington/utils/feature-flags'

const featureFlagCookieCodec: Pick<FeatureFlagCookieCodec, 'decodeBase64'> = {
  decodeBase64: value => Buffer.from(value, 'base64').toString('utf8'),
}

function getFeatureFlagCookieOptions(): FeatureFlagCookieOptions {
  return {
    maxCookieLength: parseFeatureFlagCookieMaxLength(
      process.env.FEATURE_FLAG_COOKIE_MAX_LENGTH,
      DEFAULT_FEATURE_FLAG_COOKIE_MAX_LENGTH,
    ),
  }
}

/** A server-side gate. Browser cookie overrides change only what the web app shows. */
export async function isFeatureFlagEnabled(
  name: keyof typeof featureFlagsConfig.defaultFields,
): Promise<boolean> {
  await featureFlagsConfig.waitForInitialization()
  return featureFlagsConfig.getFields()[name] === true
}

export function getFeatureFlags(): FeatureFlags {
  return {
    ...extractBooleanFeatureFlags(featureFlagsConfig.defaultFields),
    ...extractBooleanFeatureFlags(featureFlagsConfig.getFields()),
  }
}

export function getFeatureFlagsWithOverrides(overrides: FeatureFlags): FeatureFlags {
  const flags = getFeatureFlags()
  for (const [key, value] of Object.entries(overrides)) {
    if (Object.hasOwn(flags, key) && typeof value === 'boolean') {
      flags[key] = value
    }
  }
  return flags
}

export function parseFeatureFlagCookie(cookieValue: string): FeatureFlags {
  return parseSharedFeatureFlagCookie(
    cookieValue,
    featureFlagCookieCodec,
    getFeatureFlagCookieOptions(),
  )
}
