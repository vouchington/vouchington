import { read } from '@data-stores/psql'
import sql from 'sql-template-strings'
import { processAppleMembershipVerification } from './apple/process-verification.mts'
import { processGooglePlayMembershipVerification } from './google/process-verification.mts'
import { processMicrosoftStoreMembershipVerification } from './microsoft/process-verification.mts'
import { isStoreBillingEnabled } from './purchase-controls.mts'
import { rejectUnavailableMembershipProvider } from './provider-unavailable.mts'

export async function processMembershipVerification(verificationId: string): Promise<void> {
  // A store notification's verification is keyed by the ID of the evidence the webhook stored.
  const { rows } = await read<{
    provider: string
    from_notification: boolean
  }>(sql`/* processMembershipVerification.provider */
    SELECT context.provider, EXISTS (
      SELECT 1 FROM membership_provider_evidence_records notification
      WHERE notification.id = verification.idempotency_key
        AND notification.membership_provider_context_id = verification.membership_provider_context_id
        AND notification.provider_event_id IS NOT NULL
    ) AS from_notification
    FROM membership_verifications verification
    JOIN membership_provider_contexts context ON context.id = verification.membership_provider_context_id
    WHERE verification.id = ${verificationId}
      AND verification.verified_at IS NULL AND verification.conflicted_at IS NULL
      AND verification.rejected_at IS NULL LIMIT 1`)
  const provider = rows[0]?.provider
  // A client's verification stays pending while its store is switched off; recovery processes it once
  // the switch is on. A notification's runs anyway: it may revoke access that was already granted.
  if (
    !rows[0]?.from_notification &&
    (provider === 'apple_app_store' ||
      provider === 'google_play' ||
      provider === 'microsoft_store') &&
    !(await isStoreBillingEnabled(provider))
  )
    return
  // A misconfigured adapter throws MembershipProviderUnavailableError; the worker delays and
  // retries it so a deploy-time config outage never rejects in-flight purchases.
  switch (provider) {
    case 'apple_app_store':
      await processAppleMembershipVerification(verificationId)
      return
    case 'google_play':
      await processGooglePlayMembershipVerification(verificationId)
      return
    case 'microsoft_store':
      await processMicrosoftStoreMembershipVerification(verificationId)
      return
    default:
      // No adapter exists for this provider, so the rejection is permanent.
      if (rows.length) await rejectUnavailableMembershipProvider(verificationId)
  }
}
