import { read, write } from '@data-stores/psql'
import sql from 'sql-template-strings'
import type { PrivateUser } from '../services/users/types.mts'
import { copyrightPlacementPartiesSql } from '../data-stores/psql/copyright-placement-parties.mts'
import type { CopyrightImageSelector } from '../services/copyright-notices/placement-resolution.mts'
import { claimantCanViewCopyrightImagePlacements } from '../services/copyright-notices/placement-visibility-batch.mts'

type CopyrightPlacementPartyPurpose = Parameters<typeof copyrightPlacementPartiesSql>[0]

/** Reads the production policy fragment at its target-correlated database boundary. */
export async function readTestCopyrightPlacementParties(
  targetId: string,
  purpose: CopyrightPlacementPartyPurpose,
): Promise<string[]> {
  const statement = sql`/* readTestCopyrightPlacementParties */
    SELECT DISTINCT party.user_id
    FROM copyright_notice_targets target
    CROSS JOIN LATERAL `
  // The production fragment selects parties by policy purpose. Copying it would bypass the policy under test.
  statement.append(copyrightPlacementPartiesSql(purpose))
  statement.append(sql` party WHERE target.id = ${targetId} AND party.user_id IS NOT NULL
    ORDER BY party.user_id`)
  const { rows } = await read<{ user_id: string }>(statement)
  return rows.map(row => row.user_id)
}

/** Exercises claimant visibility with the production query executor. */
export async function testClaimantCanViewCopyrightImage(
  selector: CopyrightImageSelector,
  claimant: PrivateUser | null,
): Promise<boolean> {
  return (await claimantCanViewCopyrightImagePlacements([selector], claimant, write))[0] ?? false
}
