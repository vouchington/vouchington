import type { TransactionQuery } from '@data-stores/psql/types'
import { decryptSecret } from '@modules/token-secrets'
import type { PrivateUser } from '@services/users/types'
import { selectParticipantNoticeSubmissions } from './bounded-reads.mts'
import { isCopyrightEuRedressEnabled } from './config.mts'
import {
  selectCopyrightParticipantStatements,
  type CopyrightParticipantStatement,
} from './participant-statements.mts'
import {
  selectEuParticipantSettlements,
  type EuParticipantSettlement,
} from './read-models-eu-settlements.mts'
import type { CopyrightEuParticipantCase } from './read-models-notice-types.mts'
import {
  getTerritorialInformedWindow,
  type TerritorialInformedWindow,
} from './territorial-informed-at.mts'
import { territorialLabels } from './territorial-labels.mts'
import type { PageInfo } from '@voucha/types/pagination'

export type EuParticipantNoticeHead = {
  id: string
  claimant_user_id: string | null
  viewer_role: 'claimant' | 'poster' | 'staff'
  is_poster: boolean
  decision_id: string | null
  decision_outcome: 'restrict' | 'no_action' | null
  decision_decided_at: Date | null
  decision_reopened_at: Date | null
  own_request_id: string | null
  own_request_idempotency_key: string | null
  own_request_filed_by: 'notifier' | 'poster' | 'reviewer' | null
  own_request_received_at: Date | null
  own_request_explanation_ciphertext: string | null
  own_request_staff_disposition: 'maintain' | 'revoke' | null
  own_request_rationale_ciphertext: string | null
  own_request_decided_at: Date | null
}

export type EuParticipantCaseTransactionData = {
  informed: TerritorialInformedWindow
  settlements: { results: EuParticipantSettlement[]; page_info: PageInfo }
  submissions: Awaited<ReturnType<typeof selectParticipantNoticeSubmissions>>
  statements: CopyrightParticipantStatement[]
}

/** Runs all EU-specific participant reads sequentially inside the caller's transaction. */
export async function readEuParticipantCaseData(
  head: EuParticipantNoticeHead,
  currentUserId: string,
  transaction: TransactionQuery,
): Promise<EuParticipantCaseTransactionData> {
  const notifier = head.claimant_user_id === currentUserId
  const informed =
    head.decision_id && head.decision_decided_at && (notifier || head.is_poster)
      ? await getTerritorialInformedWindow(
          {
            noticeId: head.id,
            decidedAt: head.decision_decided_at,
            notifier,
            posterUserId: head.is_poster ? currentUserId : undefined,
          },
          transaction,
        )
      : { informed_at: null, window_ends_at: null }
  // oxlint-disable react-doctor/async-parallel -- all reads share one transaction client, which must not run Promise.all
  // ast-grep-ignore: no-three-sequential-awaits -- all reads share one transaction client, which must not run Promise.all
  const settlements = await selectEuParticipantSettlements(
    head.id,
    currentUserId,
    head.viewer_role === 'staff',
    transaction,
  )
  const submissions = await selectParticipantNoticeSubmissions(
    head.id,
    currentUserId,
    head.viewer_role === 'staff',
    transaction,
  )
  const statements = await selectCopyrightParticipantStatements(
    head.id,
    currentUserId,
    head.viewer_role,
    transaction,
  )
  // oxlint-enable react-doctor/async-parallel
  return { informed, settlements, submissions, statements }
}

/** Builds the EU participant section after the transaction has committed. */
export async function buildEuParticipantCase(
  head: EuParticipantNoticeHead,
  data: EuParticipantCaseTransactionData,
): Promise<CopyrightEuParticipantCase> {
  const hasOpenComplaintWindow =
    head.decision_id !== null && head.decision_reopened_at === null && head.own_request_id === null
  const euRedressEnabled = hasOpenComplaintWindow ? await isCopyrightEuRedressEnabled() : false
  const labels = territorialLabels('eu_dsa')
  const complaint = {
    can_submit:
      euRedressEnabled &&
      head.decision_id !== null &&
      !head.decision_reopened_at &&
      !head.own_request_id &&
      (head.viewer_role === 'staff' ||
        !data.informed.window_ends_at ||
        new Date() <= data.informed.window_ends_at),
    window_ends_at: data.informed.window_ends_at,
    request:
      head.own_request_id &&
      head.own_request_idempotency_key &&
      head.own_request_filed_by &&
      head.own_request_received_at &&
      head.own_request_explanation_ciphertext
        ? {
            id: head.own_request_id,
            received_at: head.own_request_received_at,
            filed_by: head.own_request_filed_by,
            explanation: decryptSecret(
              head.own_request_explanation_ciphertext,
              `${labels.redressPurpose}:${head.own_request_idempotency_key}`,
            ),
          }
        : null,
    decision:
      head.own_request_id &&
      head.own_request_staff_disposition &&
      head.own_request_rationale_ciphertext &&
      head.own_request_decided_at
        ? {
            staff_disposition: head.own_request_staff_disposition,
            rationale: decryptSecret(
              head.own_request_rationale_ciphertext,
              `${labels.redressDecisionPurpose}:${head.own_request_id}`,
            ),
            decided_at: head.own_request_decided_at,
          }
        : null,
  }
  return {
    outcome: head.decision_outcome,
    decided_at: head.decision_decided_at,
    informed_at: data.informed.informed_at,
    reopened_at: head.decision_reopened_at,
    complaint,
    dispute_settlements: data.settlements.results,
    dispute_settlements_page_info: data.settlements.page_info,
  }
}

export type EuParticipantViewer = Pick<PrivateUser, 'id'>
