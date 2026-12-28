import 'server-only'

import { Buffer } from 'node:buffer'
import { cookies } from 'next/headers'
import { FF_COOKIE } from '@ts-shared/feature-flags'
import {
  parseFeatureFlagCookie as parseSharedFeatureFlagCookie,
  type FeatureFlagCookieCodec,
  type FeatureFlags,
} from '@vouchington/utils/feature-flags'
import { getFeatureFlags } from '@/lib/api/server/feature-flags'
import { createSharedRead } from '@/lib/shared-read'
import { featureFlagCookieMaxLengthFromEnv } from './cookie-max-length'
import { mergeFeatureFlagOverrides } from './shared'

const GLOBAL_FEATURE_FLAGS_REQUEST_KIND = 'global-feature-flags'

const featureFlagCookieCodec: FeatureFlagCookieCodec = {
  encodeBase64: value => Buffer.from(value, 'utf8').toString('base64'),
  decodeBase64: value => Buffer.from(value, 'base64').toString('utf8'),
}

async function getServerFeatureFlagOverrides(): Promise<FeatureFlags> {
  const cookieStore = await cookies()
  const raw = cookieStore.get(FF_COOKIE)?.value
  if (!raw) return {}

  return parseSharedFeatureFlagCookie(raw, featureFlagCookieCodec, {
    maxCookieLength: featureFlagCookieMaxLengthFromEnv(),
  })
}

async function getEffectiveServerFeatureFlags(): Promise<FeatureFlags> {
  const overrides = await getServerFeatureFlagOverrides()
  return mergeFeatureFlagOverrides(await getGlobalServerFeatureFlags(), overrides)
}

/**
 * The cookie-less (global) flag set, shared by every render in this process. The empty `Cookie`
 * header keeps one viewer's `ff` override out of the shared entry, and only `flags` is kept.
 */
const readGlobalFeatureFlags = createSharedRead(async (): Promise<FeatureFlags> => {
  const response = await getFeatureFlags({
    headers: { Cookie: '', 'x-voucha-request-kind': GLOBAL_FEATURE_FLAGS_REQUEST_KIND },
  })
  return response.flags
})

export async function getGlobalServerFeatureFlags(onFailure?: () => void): Promise<FeatureFlags> {
  try {
    // A copy, so a caller that edits its flags cannot change what later renders get.
    return { ...(await readGlobalFeatureFlags()) }
  } catch (err) {
    // Pages must keep rendering with flags reading as "off" rather than 500ing, so this is not
    // rethrown — but a swallowed failure with no trace is exactly the bug this replaces, so it is
    // logged once, here, at the only place the distinction between "unreadable" and "off" is
    // discarded. A rejected read is not cached, so the next render reads again.
    console.error('getGlobalServerFeatureFlags: failed to read global feature flags', err)
    onFailure?.()
    return {}
  }
}

export async function getEffectiveServerFeatureFlag(name: string): Promise<boolean> {
  const flags = await getEffectiveServerFeatureFlags()
  return flags[name] === true
}
