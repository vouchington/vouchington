import type { TransactionQuery } from '@data-stores/psql/types'
import { copyrightPlacementPartiesSql } from '@data-stores/psql/copyright-placement-parties'
import sql from 'sql-template-strings'

type CaseParty = { user_id: string; is_incident_party: boolean }

/** Include durable parties and all live sources that can add a preservation interest. */
export async function readCopyrightCasePartyPage(
  query: TransactionQuery,
  noticeId: string,
  afterId: string | null,
) {
  const statement = sql`/* readCopyrightCasePurgeParties */
    WITH parties AS (
      SELECT account_user_id AS user_id, is_incident_party
      FROM copyright_notice_party_identities WHERE copyright_notice_id = ${noticeId}
      UNION ALL
      SELECT claimant_user_id, false FROM copyright_notices WHERE id = ${noticeId}
      UNION ALL
      SELECT submitted_by_id, false FROM copyright_notice_submissions WHERE copyright_notice_id = ${noticeId}
      UNION ALL
      SELECT account_user_id, true FROM copyright_repeat_infringer_incidents WHERE copyright_notice_id = ${noticeId}
      UNION ALL
      SELECT surface_owner_user_id, false FROM copyright_notice_targets WHERE copyright_notice_id = ${noticeId}
      UNION ALL
      SELECT party.user_id, false FROM copyright_notice_targets target
      CROSS JOIN LATERAL `.append(copyrightPlacementPartiesSql('retain'))
    .append(sql` party WHERE target.copyright_notice_id = ${noticeId}
    ) SELECT user_id, bool_or(is_incident_party) AS is_incident_party
    FROM parties
    WHERE user_id IS NOT NULL AND (${afterId}::uuid IS NULL OR user_id > ${afterId}::uuid)
    GROUP BY user_id ORDER BY user_id LIMIT 100`)
  return (await query<CaseParty>(statement)).rows
}

async function readCopyrightCaseParties(query: TransactionQuery, noticeId: string) {
  const parties: CaseParty[] = []
  let afterId: string | null = null
  for (;;) {
    // no-mistakes-disable-next-line query-reached-per-item: The keyset page includes every case party for preservation and user-lock ordering.
    const page = await readCopyrightCasePartyPage(query, noticeId, afterId) // oxlint-disable-line no-await-in-loop -- Each indexed case page advances from the previous cursor.
    parties.push(...page)
    if (page.length < 100) return parties
    afterId = page.at(-1)!.user_id
  }
}

export async function lockCopyrightCasePurgeParties(query: TransactionQuery, noticeId: string) {
  const parties = await readCopyrightCaseParties(query, noticeId)
  // Account deletion and account hold placement own the users row before touching case evidence.
  // lock-reason: prevents: purging evidence while a party receives a preservation hold; writer: account hold placement.
  await query(sql`/* lockCopyrightCasePurgeParties */
    SELECT id FROM users WHERE id = ANY(${parties.map(party => party.user_id)}::uuid[])
    ORDER BY id FOR SHARE`)
  return parties
}

/** Re-read after locking the case. A changed party set needs a fresh users-first transaction. */
export async function recheckCopyrightCasePurgeParties(
  query: TransactionQuery,
  noticeId: string,
  parties: readonly CaseParty[],
): Promise<boolean> {
  const current = await readCopyrightCaseParties(query, noticeId)
  if (
    current.length !== parties.length ||
    current.some((party, index) => party.user_id !== parties[index]?.user_id)
  ) {
    throw new Error('Copyright case parties changed while taking locks')
  }
  const { rows } = await query<{ blocked: boolean }>(sql`
    /* recheckCopyrightCasePurgeParties */
    WITH party AS MATERIALIZED (
      SELECT * FROM unnest(
        ${current.map(member => member.user_id)}::uuid[],
        ${current.map(member => member.is_incident_party)}::boolean[]
      ) AS members(user_id, is_incident_party)
    ), party_clock AS (
      SELECT max(GREATEST(identity.last_legal_preservation_hold_released_at, identity.purged_at)) AS at
      FROM party JOIN retained_user_identities identity ON identity.id = party.user_id
    ), advanced AS (
      UPDATE copyright_notices notice SET last_legal_activity_at = party_clock.at
      FROM party_clock WHERE notice.id = ${noticeId} AND party_clock.at > notice.last_legal_activity_at
      RETURNING notice.id
    )
    SELECT EXISTS (
      SELECT 1 FROM party
      LEFT JOIN copyright_repeat_infringer_account_states state ON state.account_user_id = party.user_id
      WHERE EXISTS (
        SELECT 1 FROM user_legal_preservation_holds hold
        WHERE hold.account_user_id = party.user_id AND hold.released_at IS NULL
      ) OR (party.is_incident_party AND (
        state.current_open_review_identity_id IS NOT NULL OR state.is_termination_in_effect
        OR (state.current_outcome IN ('restrict', 'terminate') AND EXISTS (
          SELECT 1 FROM user_suspensions suspension
          WHERE suspension.user_id = party.user_id AND suspension.lifted_at IS NULL
        ))
      ))
    ) AS blocked`)
  return rows[0]!.blocked
}
