'use client'

import { Button } from '@/components/ui/button'
import { assessCopyrightLegalHold } from '@/lib/api/client/copyright-notices'
import type { CopyrightStaffQueueItem } from '@/types/copyright-notices'
import type { SubmitReview } from './copyright-staff-review-buttons'
import {
  CopyrightStaffLegalHoldTargetSelector,
  CopyrightStaffProceedingFields,
  type LegalHoldProceedingKind,
} from './copyright-staff-legal-hold-fields'

export type LegalHoldAssessmentFieldsProps = {
  ccbClaimKind: 'claim' | 'counterclaim'
  commencedAt: string
  fromOriginalClaimant: boolean
  hold: CopyrightStaffQueueItem['legal_holds'][number]
  pending: boolean
  proceedingKind: LegalHoldProceedingKind
  rationale: string
  receivedAt: string
  sameMaterial: boolean
  selectedTargetIds: string[]
  setCcbClaimKind: (value: 'claim' | 'counterclaim') => void
  setCommencedAt: (value: string) => void
  setFromOriginalClaimant: (value: boolean) => void
  setProceedingKind: (value: LegalHoldProceedingKind) => void
  setReceivedAt: (value: string) => void
  setSameMaterial: (value: boolean) => void
  setSelectedTargetIds: React.Dispatch<React.SetStateAction<string[]>>
  submit: SubmitReview
  targets: CopyrightStaffQueueItem['targets']
}

export function LegalHoldAssessmentFields({
  ccbClaimKind,
  commencedAt,
  fromOriginalClaimant,
  hold,
  pending,
  proceedingKind,
  rationale,
  receivedAt,
  sameMaterial,
  selectedTargetIds,
  setCcbClaimKind,
  setCommencedAt,
  setFromOriginalClaimant,
  setProceedingKind,
  setReceivedAt,
  setSameMaterial,
  setSelectedTargetIds,
  submit,
  targets,
}: LegalHoldAssessmentFieldsProps) {
  const canRecord =
    !pending &&
    rationale.trim().length > 0 &&
    selectedTargetIds.length > 0 &&
    (proceedingKind === 'none' || (commencedAt.length > 0 && receivedAt.length > 0))
  const hasProceeding = proceedingKind !== 'none'
  return (
    <div className='space-y-2 rounded border p-3'>
      <fieldset
        disabled={pending}
        className='min-w-0 space-y-2'
      >
        <CopyrightStaffProceedingFields
          ccbClaimKind={ccbClaimKind}
          commencedAt={commencedAt}
          disabled={pending}
          fromOriginalClaimant={fromOriginalClaimant}
          proceedingKind={proceedingKind}
          receivedAt={receivedAt}
          sameMaterial={sameMaterial}
          setCcbClaimKind={setCcbClaimKind}
          setCommencedAt={setCommencedAt}
          setFromOriginalClaimant={setFromOriginalClaimant}
          setProceedingKind={setProceedingKind}
          setReceivedAt={setReceivedAt}
          setSameMaterial={setSameMaterial}
        />
        <CopyrightStaffLegalHoldTargetSelector
          disabled={pending}
          holdId={hold.submission_id}
          selectedTargetIds={selectedTargetIds}
          setSelectedTargetIds={setSelectedTargetIds}
          targets={targets}
        />
      </fieldset>
      <Button
        data-pw='copyright-staff-case-legal-hold-submit'
        disabled={!canRecord}
        onClick={() =>
          submit(
            () =>
              assessCopyrightLegalHold(hold.submission_id, {
                rationale,
                is_from_original_claimant: fromOriginalClaimant,
                proceeding_kind: proceedingKind === 'none' ? null : proceedingKind,
                ccb_claim_kind: proceedingKind === 'ccb' ? ccbClaimKind : null,
                commenced_at:
                  hasProceeding && commencedAt ? new Date(commencedAt).toISOString() : null,
                received_by_designated_agent_at:
                  hasProceeding && receivedAt ? new Date(receivedAt).toISOString() : null,
                is_same_material: sameMaterial,
                target_ids: selectedTargetIds,
              }),
            'Legal hold assessment recorded.',
          )
        }
      >
        Record assessment
      </Button>
    </div>
  )
}
