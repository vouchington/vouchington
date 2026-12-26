import { write } from '@data-stores/psql'
import sql from 'sql-template-strings'
import { processAppleMembershipVerification } from './apple/process-verification.mts'
import { processGooglePlayMembershipVerification } from './google/process-verification.mts'
import { processMicrosoftStoreMembershipVerification } from './microsoft/process-verification.mts'
import { isStoreBillingEnabled } from './purchase-controls.mts'
import { rejectUnavailableMembershipProvider } from './provider-unavailable.mts'

export async function processMembershipVerification(verificationId: string): Promise<void> {
  // The job runs right after the insert. A lagging replica would drop it as already settled.
  const { rows } = await write<{
    provider: string
    is_server_initiated: boolean
  }>(sql`/* processMembershipVerification.provider */
    SELECT context.provider, verification.is_server_initiated
    FROM membership_verifications verification
    JOIN membership_provider_contexts context ON context.id = verification.membership_provider_context_id
    WHERE verification.id = ${verificationId}
      AND verification.verified_at IS NULL AND verification.conflicted_at IS NULL
      AND verification.rejected_at IS NULL LIMIT 1`)
  const provider = rows[0]?.provider
  // A client's verification stays pending while its store is switched off; recovery processes it once
  // the switch is on. A server-initiated one runs anyway: it keeps an existing purchase up to date.
  if (
    !rows[0]?.is_server_initiated &&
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
