import { getAppleAppStoreRootCertificates } from '@voucha/config/apple-app-store-root-certificates'
import type { AppleMembershipProviderEnvironment } from './types.mts'
import {
  createAppleTransactionVerifier,
  type AppleTransactionVerifier,
} from './verify-transaction.mts'
import { MembershipProviderUnavailableError } from '../provider-unavailable.mts'

export function createConfiguredAppleTransactionVerifier(options: {
  applicationId: string
  appAppleId?: number
  environment: AppleMembershipProviderEnvironment
}): AppleTransactionVerifier {
  return createAppleTransactionVerifier({
    appleRootCertificates: getAppleAppStoreRootCertificates(),
    applicationId: options.applicationId,
    appAppleId:
      options.appAppleId ??
      getConfiguredAppleAppStoreId(options.environment, options.applicationId),
    environment: options.environment,
  })
}

export function getConfiguredAppleAppStoreId(
  environment: AppleMembershipProviderEnvironment,
  applicationId?: string,
): number | undefined {
  if (environment === 'test') return undefined
  const mac =
    applicationId !== undefined &&
    applicationId === process.env.APPLE_MACOS_APP_STORE_APPLICATION_ID
  const rawAppId = mac
    ? process.env.APPLE_MACOS_APP_STORE_APP_ID
    : process.env.APPLE_APP_STORE_APP_ID
  const appId = rawAppId ? Number(rawAppId) : Number.NaN
  if (!Number.isSafeInteger(appId) || appId <= 0)
    throw new MembershipProviderUnavailableError(
      mac
        ? 'APPLE_MACOS_APP_STORE_APP_ID must be a positive integer in production'
        : 'APPLE_APP_STORE_APP_ID must be a positive integer in production',
    )
  return appId
}
