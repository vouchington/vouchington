import {
  getAppleMembershipContexts,
  getMembershipProviderContext,
} from '@voucha/config/membership-providers'
import { createCodedError } from '@vouchington/sentry'
import { INVALID_INPUT } from '@modules/on-error/error-codes'
import type { MembershipPurchaseProvider } from './purchase-intent-launches.mts'

export function purchaseContext(provider: MembershipPurchaseProvider, applicationId?: string) {
  if (provider !== 'apple_app_store') {
    if (applicationId !== undefined)
      throw createCodedError(422, 'Only Apple accepts an application selector.', INVALID_INPUT)
    return getMembershipProviderContext(provider)
  }
  const contexts = getAppleMembershipContexts()
  const selected =
    applicationId === undefined && contexts.length === 1
      ? contexts[0]
      : contexts.find(item => item.applicationId === applicationId)
  if (!selected)
    throw createCodedError(422, 'Select a configured Apple application.', INVALID_INPUT)
  return selected
}
