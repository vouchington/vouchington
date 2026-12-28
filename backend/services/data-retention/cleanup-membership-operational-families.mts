import {
  cleanupStripeLeftBillingReports,
  type StripeLeftBillingReportCleanupOptions,
} from './cleanup-stripe-left-billing-reports.mts'
import {
  cleanupDeliveredMembershipEntitlementEffects,
  cleanupEndedMembershipRenewalNotices,
  cleanupTerminalGooglePlayAcknowledgments,
  type MembershipOperationalCleanupOptions,
} from './cleanup-membership-operational.mts'

type MembershipOperationalFamily =
  | 'deliveredMembershipEntitlementEffects'
  | 'stripeLeftBillingReports'
  | 'endedMembershipRenewalNotices'
  | 'terminalGooglePlayAcknowledgments'

type CleanupPage = { deleted: number; hasMore: boolean }

/** A continuation passes only the families that exceeded the previous run's cap. */
export async function cleanupMembershipOperational(
  options: Record<
    Exclude<MembershipOperationalFamily, 'stripeLeftBillingReports'>,
    MembershipOperationalCleanupOptions
  > & { stripeLeftBillingReports: StripeLeftBillingReportCleanupOptions },
  activeFamilies?: readonly string[],
): Promise<Record<MembershipOperationalFamily, CleanupPage>> {
  const idle: CleanupPage = { deleted: 0, hasMore: false }
  const active = (family: MembershipOperationalFamily) =>
    activeFamilies === undefined || activeFamilies.includes(family)
  const deliveredMembershipEntitlementEffects = active('deliveredMembershipEntitlementEffects')
    ? await cleanupDeliveredMembershipEntitlementEffects(
        options.deliveredMembershipEntitlementEffects,
      )
    : idle
  const stripeLeftBillingReports = active('stripeLeftBillingReports')
    ? await cleanupStripeLeftBillingReports(options.stripeLeftBillingReports)
    : idle
  const endedMembershipRenewalNotices = active('endedMembershipRenewalNotices')
    ? await cleanupEndedMembershipRenewalNotices(options.endedMembershipRenewalNotices)
    : idle
  const terminalGooglePlayAcknowledgments = active('terminalGooglePlayAcknowledgments')
    ? await cleanupTerminalGooglePlayAcknowledgments(options.terminalGooglePlayAcknowledgments)
    : idle
  return {
    deliveredMembershipEntitlementEffects,
    stripeLeftBillingReports,
    endedMembershipRenewalNotices,
    terminalGooglePlayAcknowledgments,
  }
}
