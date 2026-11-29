import { randomUUID } from 'node:crypto'
import { write } from '@data-stores/psql'
import sql from 'sql-template-strings'
import type { CopyrightNoticeSchemaFixture } from './copyright-notice-schema-types.mts'

export function rejectCopyrightNotificationWithAnotherEntity(
  fixture: CopyrightNoticeSchemaFixture,
) {
  return write(sql`/* rejectCopyrightNotificationWithAnotherEntity */
    INSERT INTO notifications (
      user_id, entity_type, kind, copyright_notice_id, actor_user_id, delivery_type, target_path
    ) VALUES (
      ${fixture.actorUserId}, 'copyright_notice', 'copyright_status_update', ${fixture.noticeId}, ${fixture.actorUserId},
      'subscription', '/copyright/notices/test'
    )`)
}

export function rejectCopyrightFinalReviewWithoutHuman(fixture: CopyrightNoticeSchemaFixture) {
  return write(sql`/* rejectCopyrightFinalReviewWithoutHuman */
    UPDATE copyright_restrictions SET human_reviewed_at = CURRENT_TIMESTAMP, human_review_action = 'confirm'
    WHERE id = ${fixture.restrictionId}`)
}

export function rejectCopyrightRestrictionDeletion(fixture: CopyrightNoticeSchemaFixture) {
  return write(sql`/* rejectCopyrightRestrictionDelete */
    DELETE FROM copyright_restrictions WHERE id = ${fixture.restrictionId}`)
}

export function rejectCopyrightSubmissionMutation(fixture: CopyrightNoticeSchemaFixture) {
  return write(sql`/* rejectCopyrightSubmissionMutation */
    UPDATE copyright_notice_submissions SET body_ciphertext = 'v1:changed' WHERE id = ${fixture.submissionId}`)
}

export function rejectCopyrightTargetWithUnknownPlacement(fixture: CopyrightNoticeSchemaFixture) {
  return write(sql`/* rejectCopyrightTargetWithUnknownPlacement */
    INSERT INTO copyright_notice_targets (copyright_notice_id, placement_id, placement_revision, hosted_use_url)
    VALUES (${fixture.noticeId}, ${randomUUID()}, 1, 'https://example.test/missing-placement')`)
}

export async function rejectCopyrightTargetImageWithWrongBinding(
  fixture: CopyrightNoticeSchemaFixture,
) {
  const otherImageId = randomUUID()
  await write(sql`/* seedWrongCopyrightImageBinding:image */
    INSERT INTO retained_image_identities (id, created_by_id)
    VALUES (${otherImageId}, ${fixture.actorUserId})`)
  return write(sql`/* rejectCopyrightTargetImageWithWrongBinding */
    WITH target AS (
      INSERT INTO copyright_notice_targets (copyright_notice_id, placement_id, placement_revision, hosted_use_url)
      VALUES (${fixture.noticeId}, ${fixture.placementId}, 2, 'https://example.test/wrong-binding')
      RETURNING id, placement_id
    )
    INSERT INTO copyright_notice_target_images (copyright_notice_target_id, placement_id, image_id, binding_family)
    SELECT id, placement_id, ${otherImageId}, 'post' FROM target`)
}

export async function rejectCopyrightTargetImageWithSurfaceBinding(
  fixture: CopyrightNoticeSchemaFixture,
) {
  const surfacePlacementId = randomUUID()
  await write(sql`/* seedCopyrightSurfaceBinding */
    INSERT INTO retained_image_placement_bindings (placement_id, image_id, binding_family)
    VALUES (${surfacePlacementId}, ${fixture.imageId}, 'surface')`)
  return write(sql`/* rejectCopyrightTargetImageWithSurfaceBinding */
    WITH target AS (
      INSERT INTO copyright_notice_targets (copyright_notice_id, placement_id, placement_revision, hosted_use_url)
      VALUES (${fixture.noticeId}, ${surfacePlacementId}, 1, 'https://example.test/surface-binding')
      RETURNING id, placement_id
    )
    INSERT INTO copyright_notice_target_images (copyright_notice_target_id, placement_id, image_id, binding_family)
    SELECT id, placement_id, ${fixture.imageId}, 'post' FROM target`)
}

export async function acceptCopyrightTargetImageWithSurfaceBinding(
  fixture: CopyrightNoticeSchemaFixture,
): Promise<void> {
  const surfacePlacementId = randomUUID()
  await write(sql`/* acceptCopyrightTargetImageWithSurfaceBinding:binding */
    INSERT INTO retained_image_placement_bindings (placement_id, image_id, binding_family)
    VALUES (${surfacePlacementId}, ${fixture.imageId}, 'surface')`)
  await write(sql`/* acceptCopyrightTargetImageWithSurfaceBinding:target */
    WITH target AS (
      INSERT INTO copyright_notice_targets (copyright_notice_id, placement_id, placement_revision, hosted_use_url)
      VALUES (${fixture.noticeId}, ${surfacePlacementId}, 1, 'https://example.test/surface-binding')
      RETURNING id, placement_id
    )
    INSERT INTO copyright_notice_target_images (copyright_notice_target_id, placement_id, image_id, binding_family)
    SELECT id, placement_id, ${fixture.imageId}, 'surface' FROM target`)
}

export function rejectCopyrightLifecycleCrossCaseAction(fixture: CopyrightNoticeSchemaFixture) {
  return write(sql`/* rejectCopyrightLifecycleCrossCaseAction */
    WITH other_notice AS (
      INSERT INTO copyright_notices (jurisdiction, legal_basis, received_at, claimant_contact_ciphertext,
        work_description, policy_version)
      VALUES ('us_dmca', 'copyright', CURRENT_TIMESTAMP, 'ciphertext', 'Other work', 'test-v1')
      RETURNING id
    )
    INSERT INTO copyright_notice_lifecycle_changes (copyright_notice_id, change_type, copyright_notice_action_intent_id)
    SELECT id, 'copyright_action_replayed', ${fixture.actionIntentId} FROM other_notice`)
}

export function rejectCopyrightLifecycleWrongSourceShape(fixture: CopyrightNoticeSchemaFixture) {
  return write(sql`/* rejectCopyrightLifecycleWrongSourceShape */
    INSERT INTO copyright_notice_lifecycle_changes (copyright_notice_id, change_type, copyright_notice_submission_id)
    VALUES (${fixture.noticeId}, 'copyright_action_replayed', ${fixture.submissionId})`)
}

export function rejectCopyrightActionIntentDeletion(fixture: CopyrightNoticeSchemaFixture) {
  return write(sql`/* rejectCopyrightIntentDelete */
    DELETE FROM copyright_notice_action_work_items WHERE id = ${fixture.actionIntentId}`)
}

async function createOwnerInfoDeliveryIntent(fixture: CopyrightNoticeSchemaFixture) {
  const { rows } = await write<{ id: string }>(sql`/* createOwnerInfoDeliveryIntent */
    WITH recipient AS (
      INSERT INTO users DEFAULT VALUES RETURNING id
    )
    INSERT INTO copyright_notice_delivery_work_items (
      copyright_notice_id, copyright_notice_target_id, recipient_user_id, recipient_role,
      delivery_kind, target_path, channel, idempotency_key
    )
    SELECT
      ${fixture.noticeId}, ${fixture.targetId}, recipient.id, 'informed_owner',
      'owner_information_notice', '/communities/original', 'in_app',
      ${`delivery-immutability-${randomUUID()}`}
    FROM recipient
    RETURNING id`)
  return rows[0]!.id
}

export async function rejectCopyrightDeliveryIntentTargetMutation(
  fixture: CopyrightNoticeSchemaFixture,
) {
  const intentId = await createOwnerInfoDeliveryIntent(fixture)
  const otherPlacementId = randomUUID()
  const { rows } = await write<{ id: string }>(sql`/* createSecondCopyrightDeliveryTarget */
    WITH binding AS (
      INSERT INTO retained_image_placement_bindings (placement_id, image_id, binding_family)
      VALUES (${otherPlacementId}, ${fixture.imageId}, 'post')
      RETURNING placement_id
    )
    INSERT INTO copyright_notice_targets (
      copyright_notice_id, placement_id, placement_revision, hosted_use_url
    )
    SELECT ${fixture.noticeId}, placement_id, 1, ${`https://example.test/other-${randomUUID()}`}
    FROM binding
    RETURNING id`)
  return write(sql`/* rejectCopyrightDeliveryIntentTargetMutation */
    UPDATE copyright_notice_delivery_work_items
    SET copyright_notice_target_id = ${rows[0]!.id}
    WHERE id = ${intentId}`)
}

export async function rejectCopyrightDeliveryIntentTargetPathMutation(
  fixture: CopyrightNoticeSchemaFixture,
) {
  const intentId = await createOwnerInfoDeliveryIntent(fixture)
  return write(sql`/* rejectCopyrightDeliveryIntentTargetPathMutation */
    UPDATE copyright_notice_delivery_work_items
    SET target_path = '/communities/changed'
    WHERE id = ${intentId}`)
}
