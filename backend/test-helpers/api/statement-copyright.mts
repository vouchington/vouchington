import { randomBytes } from 'node:crypto'
import { testTerritorialReceiptFields } from '../copyright-territorial-receipt-fields.mts'
import { selectStaffTerritorialCases } from '../../services/copyright-notices/read-models-staff-territorial.mts'
import { beginTransaction, write } from '@data-stores/psql'
import { encodeDescendingCursorBefore } from '../modules/pagination/uuid-cursors.mts'
import sql from 'sql-template-strings'
import pgvector from 'pgvector/pg'
import { createTestExpiredTerritorialDecisionHistory } from '@voucha/test-helpers/copyright-expired-territorial-history'
import { recordEuDisputeSettlementReferral } from '../../services/copyright-notices/index.mts'
import { seedUnusedCopyrightGuestCapability } from '@voucha/test-helpers/copyright-operational-guest-capabilities'
import { confirmTestRepeatInfringerNotice } from '@voucha/test-helpers/services/copyright-notices/repeat-infringer'
import { insertTestHistoricalTerritorialComplaint } from '@voucha/test-helpers/copyright-territorial-historical-complaint'
import {
  createTestHistoricalEuDecisionWindow,
  insertTestTerritorialDecisionIntent,
} from '@voucha/test-helpers/copyright-territorial-historical-window'
import type { PrivateUser } from '../../services/users/types.mts'
import { makeRandomEmbedding } from '@voucha/test-helpers'
import { createParsedCopyrightEmailIntake } from '@voucha/test-helpers/copyright-email-intake-fixtures'
import { createTestCopyrightTrustedFlagger } from '@voucha/test-helpers/copyright-trusted-flaggers'
import { readCopyrightNoticeTargetId } from '@voucha/test-helpers/data-stores/psql/copyright-notice-reads'
import { getTestPostImagePlacement } from '@voucha/test-helpers/entities/post-images'
import { createHostedImagePost } from '@voucha/test-helpers/services/copyright-notices/hosted-post-audience'
import { createCopyrightNoticeAggregate } from '@voucha/test-helpers/services/copyright-notices/create-notice-aggregate'

export async function copyrightPaths(user: PrivateUser, staff: PrivateUser, reviewerId: string) {
  const suffix = crypto.randomUUID()
  const { postId: hostedPost, imageId } = await createHostedImagePost('public')
  const placement = await getTestPostImagePlacement(hostedPost, imageId)
  if (!placement) throw new Error('Missing copyright fixture placement')
  const notice = await createCopyrightNoticeAggregate({
    jurisdiction: 'us_dmca',
    receivedAt: new Date(),
    claimantUserId: user.id,
    claimantDisplayName: 'Test claimant',
    claimantContactCiphertext: `ciphertext-${suffix}`,
    workDescription: `Original photograph ${suffix}`,
    policyVersion: 'test-v1',
    initialSubmission: {
      kind: 'notice',
      sourceKind: 'signed_in_form',
      bodyCiphertext: `body-${suffix}`,
    },
    targets: [
      {
        placementId: placement.placement_id,
        placementRevision: placement.placement_revision,
        imageId,
        bindingFamily: 'post',
        hostedUseUrl: `https://example.test/${suffix}`,
      },
    ],
  })
  // An exact embedding match and limit=1 keep the global nearest-neighbor page local.
  const matching = await createHostedImagePost('public')
  await write(sql`/* seedBudgetSimilarityPair */
    UPDATE images SET gemini_embedding_2_embedding = ${pgvector.toSql(makeRandomEmbedding())},
      gemini_embedding_2_embedding_created_at = CURRENT_TIMESTAMP
    WHERE id = ANY(${[imageId, matching.imageId]}::uuid[])
  `)
  // Association search caps candidates before filtering on work_description.
  const after = encodeDescendingCursorBefore(notice.id, `copyright-notice-association:${suffix}`)
  const target = await readCopyrightNoticeTargetId(notice.id)
  const intake = await createParsedCopyrightEmailIntake()
  const flagger = await createTestCopyrightTrustedFlagger(staff, reviewerId)
  const eu = await createTestHistoricalEuDecisionWindow({ requesterUserId: user.id })
  await seedUnusedCopyrightGuestCapability(notice.id)
  const confirmed = await confirmTestRepeatInfringerNotice(reviewerId, staff)
  // Only a restrictive decision exposes poster targets. The notifier case is no-action.
  const fields = testTerritorialReceiptFields('eu_dsa')
  const restricted = await createTestExpiredTerritorialDecisionHistory('restrict', {
    receiptKey: fields.key,
  })
  await using transaction = await beginTransaction()
  await transaction(sql`/* seedBudgetRestrictedReceipt */
    INSERT INTO copyright_territorial_notice_receipts (
      copyright_notice_id, jurisdiction, copyright_jurisdiction_policy_approval_id,
      requester_user_id, requester_identity_sha256, idempotency_key, request_sha256,
      hosted_use_url, grounds_ciphertext, notifier_email_ciphertext, has_good_faith_statement
    )
    SELECT ${restricted.noticeId}, jurisdiction, copyright_jurisdiction_policy_approval_id,
      ${user.id}, ${randomBytes(32)}, ${fields.key}, ${randomBytes(32)},
      'https://example.test/use', ${fields.grounds}, ${fields.email}, TRUE
    FROM copyright_territorial_notice_receipts WHERE copyright_notice_id = ${eu.noticeId}
  `)
  // Verify the staff reader can decrypt the fixture before exposing it to parallel tests.
  const cases = await selectStaffTerritorialCases([restricted.noticeId], transaction)
  if (cases.get(restricted.noticeId)?.grounds !== 'grounds') {
    throw new Error('Unexpected restricted territorial receipt grounds')
  }
  await transaction.commit()
  await insertTestTerritorialDecisionIntent({
    noticeId: restricted.noticeId,
    role: 'poster',
    userId: reviewerId,
    state: 'sent',
    at: new Date(restricted.receivedAt.getTime() + 1_000),
  })
  await insertTestHistoricalTerritorialComplaint({
    noticeId: eu.noticeId,
    requesterUserId: user.id,
    idempotencyKey: suffix,
    receivedAt: new Date(eu.windowEndsAt.getTime() - 86_400_000),
  })
  await recordEuDisputeSettlementReferral(staff, eu.noticeId, {
    bodyName: 'Independent body',
    referredAt: new Date(),
    referredByParty: 'notifier',
    referredByUserId: user.id,
  })
  const euPath = `/api/v1/copyright-notices/${eu.noticeId}`
  const path = `/api/v1/copyright-notices/${notice.id}`
  return {
    matchingImageId: matching.imageId,
    paths: {
      '/api/v1/copyright-email-intakes/:id': `/api/v1/copyright-email-intakes/${intake.id}`,
      '/api/v1/copyright-notices/:id': path,
      '/api/v1/copyright-notices/:id/participant': `${euPath}/participant`,
      '/api/v1/copyright-notices/:id/guest-capabilities': `${path}/guest-capabilities`,
      '/api/v1/copyright-notices/:id/repeat-infringer-accounts': `/api/v1/copyright-notices/${confirmed}/repeat-infringer-accounts`,
      '/api/v1/copyright-notices/:id/targets/:targetId/image-similarity-candidates': `${path}/targets/${target}/image-similarity-candidates?limit=1`,
      '/api/v1/copyright-notices/:id/territorial-claimants': `${euPath}/territorial-claimants`,
      '/api/v1/copyright-notices/:id/territorial-posters': `/api/v1/copyright-notices/${restricted.noticeId}/territorial-posters`,
      '/api/v1/copyright-notices/:id/territorial-complaints': `${euPath}/territorial-complaints`,
      '/api/v1/copyright-notices/:id/eu-dispute-settlements': `${euPath}/eu-dispute-settlements`,
      '/api/v1/copyright-notices/:id/eu-dispute-settlements/staff': `${euPath}/eu-dispute-settlements/staff`,
      '/api/v1/copyright-notices/association-targets': `/api/v1/copyright-notices/association-targets?q=${suffix}&after=${encodeURIComponent(after)}`,
      '/api/v1/copyright-notices/claimants/:claimantUserId/misuse-summary': `/api/v1/copyright-notices/claimants/${user.id}/misuse-summary`,
      '/api/v1/copyright-trusted-flaggers/:id': `/api/v1/copyright-trusted-flaggers/${flagger.id}`,
    },
  }
}
