import { COPYRIGHT_PRESERVATION_PARTIES_SQL } from '../copyright-preservation-parties.mts'

type CaseScope = { column: string; key: string; joins?: string }

const notice: CaseScope = { column: 'copyright_notice_id', key: 'preserved.notice_id' }
const intakeLink: CaseScope = {
  column: 'copyright_notice_email_intake_id',
  key: 'link.copyright_notice_email_intake_id',
  joins:
    'JOIN copyright_notice_email_intake_notice_links link ON link.copyright_notice_id = preserved.notice_id',
}
const scopes: Readonly<Record<string, readonly CaseScope[]>> = {
  copyright_notice_lifecycle_changes: [notice, intakeLink],
  copyright_territorial_decisions: [notice],
  copyright_territorial_redress_decisions: [
    {
      column: 'copyright_territorial_redress_request_id',
      key: 'request.id',
      joins:
        'JOIN copyright_territorial_redress_requests request ON request.copyright_notice_id = preserved.notice_id',
    },
  ],
  copyright_notice_submission_assessments: [
    {
      column: 'copyright_notice_submission_id',
      key: 'submission.id',
      joins:
        'JOIN copyright_notice_submissions submission ON submission.copyright_notice_id = preserved.notice_id',
    },
  ],
  copyright_notice_email_intake_recommendations: [intakeLink],
  copyright_notice_email_intake_reviews: [
    { ...intakeLink, column: 'copyright_notice_email_intake_receipt_id' },
    { ...notice, column: 'promoted_copyright_notice_id' },
  ],
  copyright_notice_email_correspondence_reviews: [notice],
  copyright_restriction_administrator_lifts: [
    {
      column: 'copyright_restriction_id',
      key: 'restriction.id',
      joins: `JOIN copyright_notice_targets target ON target.copyright_notice_id = preserved.notice_id
       JOIN copyright_restrictions restriction ON restriction.copyright_notice_target_id = target.id`,
    },
  ],
  copyright_repeat_infringer_dispositions: [
    {
      column: 'copyright_repeat_infringer_incident_id',
      key: 'incident.id',
      joins:
        'JOIN copyright_repeat_infringer_incidents incident ON incident.copyright_notice_id = preserved.notice_id',
    },
  ],
}

/** Indexed case-party keys shared by the hold refusal and the protected-row copy. */
export function copyrightCaseHoldSources(table: string) {
  // The same held claimant, submitter, incident account, and placement parties as case erasure.
  if (COPYRIGHT_PRESERVATION_PARTIES_SQL.values.length !== 0) {
    throw new Error('Copyright preservation party SQL must be parameter-free')
  }
  const branches = Object.hasOwn(scopes, table) ? scopes[table] : undefined
  if (!branches) throw new Error(`No copyright history preservation scope for ${table}`)
  return branches.map(({ column, key, joins = '' }) => ({
    column,
    keys: `SELECT ${key} AS key
      FROM (${COPYRIGHT_PRESERVATION_PARTIES_SQL.text}) preserved ${joins}
      WHERE preserved.released_at IS NULL`,
  }))
}
