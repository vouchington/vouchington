import assert from 'node:assert/strict'
import type { TransactionQuery } from '@data-stores/psql'
import { seedUser } from '../run-support.mts'

/** One hosted-use target with an image on a single placement for every notice. */
export async function seedPendingEnforcementTargets(
  query: TransactionQuery,
  notices: string[],
  image: string,
  placement: string,
) {
  const binding = await query(
    `/* seedCopyrightPendingEnforcementBinding */
     WITH image AS (
       INSERT INTO retained_image_identities (id, created_by_id) VALUES ($1::uuid, $2::uuid)
       RETURNING id
     )
     INSERT INTO retained_image_placement_bindings (placement_id, image_id, binding_family)
     SELECT $3::uuid, id, 'post' FROM image`,
    [image, seedUser.id, placement],
  )
  assert.equal(binding.rowCount, 1)
  const targets = await query(
    `/* seedCopyrightPendingEnforcementTargets */
     WITH targets AS (
       INSERT INTO copyright_notice_targets
         (copyright_notice_id, placement_id, placement_revision, hosted_use_url)
       SELECT notice_id, $2::uuid, 1, 'https://example.test/copyright-enforcement'
       FROM unnest($1::uuid[]) AS input(notice_id) RETURNING id
     )
     INSERT INTO copyright_notice_target_images
       (copyright_notice_target_id, placement_id, image_id, binding_family)
     SELECT id, $2::uuid, $3::uuid, 'post' FROM targets`,
    [notices, placement, image],
  )
  assert.equal(targets.rowCount, notices.length)
}
