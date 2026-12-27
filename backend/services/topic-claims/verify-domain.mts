import { commitTopicClaimDecision } from './decision.mts'
import sql from 'sql-template-strings'
import assert from 'http-assert'
import { hashToken } from '@modules/token-secrets'
import { resolveTxtRecords } from './domain-verification-dns.mts'
import { fetchWellKnownToken } from './domain-verification-well-known.mts'
import {
  TOPIC_CLAIM_DNS_TXT_PREFIX,
  type TopicClaim,
  type TopicClaimVerificationMethod,
} from './config.mts'
import type { TopicClaimWriteContext } from './require-on-topic.mts'
import { getTopicClaimById } from './get.mts'

export async function verifyTopicClaimDomain(
  currentUserId: string,
  context: TopicClaimWriteContext,
): Promise<TopicClaim> {
  const {
    claim,
    verificationHostname: hostname,
    verificationTokenHash: verification_token_hash,
  } = context
  assert(claim.claimant_user_id === currentUserId, 404, 'Claim not found')
  assert(!claim.rejected_at, 409, 'Claim has been rejected')
  assert(!claim.revoked_at, 409, 'Claim has been revoked')
  assert(!claim.verified_at, 409, 'Claim is already verified')
  assert(hostname, 422, 'Topic has no hostname for domain verification')
  assert(verification_token_hash, 422, 'Verification token not issued yet')

  let matchedMethod: TopicClaimVerificationMethod | null = null

  try {
    const txtRecords = await resolveTxtRecords(`${TOPIC_CLAIM_DNS_TXT_PREFIX}.${hostname}`)
    for (const record of txtRecords) {
      const recordHash = hashToken('topic_claim_domain', record)
      if (recordHash === verification_token_hash) {
        matchedMethod = 'dns_txt'
        break
      }
    }
  } catch {
    // DNS lookup failed; try well-known
  }

  if (!matchedMethod) {
    const wellKnownContent = await fetchWellKnownToken(hostname)
    if (wellKnownContent) {
      const contentHash = hashToken('topic_claim_domain', wellKnownContent)
      if (contentHash === verification_token_hash) {
        matchedMethod = 'well_known_file'
      }
    }
  }

  assert(
    matchedMethod,
    422,
    'Verification token not found. Ensure the DNS TXT record or well-known file is in place and try again.',
  )

  return commitTopicClaimDecision('verified', async transaction => {
    const { rows: updatedRows } = await transaction(sql`/* verifyTopicClaimDomain:verify */
    UPDATE topic_claims
    SET verification_method = ${matchedMethod},
        domain_verified_at = NOW(),
        verified_at = NOW()
    WHERE id = ${claim.id}
      AND claimant_user_id = ${currentUserId}
      AND verified_at IS NULL
      AND rejected_at IS NULL
      AND revoked_at IS NULL
    RETURNING id
  `)
    const updated = updatedRows[0] && (await getTopicClaimById(claim.id, transaction))
    assert(updated, 409, 'Claim is no longer pending')
    return updated
  })
}
