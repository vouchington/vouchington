'use client'

import { useState } from 'react'
import { resolveCopyrightLegalHold } from '@/lib/api/client/copyright-notices'
import type { CopyrightStaffQueueItem } from '@/types/copyright-notices'
import { ReviewButtons, type SubmitReview } from './copyright-staff-review-buttons'
import { CopyrightStaffSubmissionGuidance } from './copyright-staff-submission-guidance'
import { LegalHoldAssessmentFields } from './copyright-staff-legal-hold-assessment'
import type { LegalHoldProceedingKind } from './copyright-staff-legal-hold-fields'
export function CopyrightStaffLegalHoldReview({
  hold,
  targets,
  pending,
  rationale,
  submit,
}: {
  hold: CopyrightStaffQueueItem['legal_holds'][number]
  targets: CopyrightStaffQueueItem['targets']
  pending: boolean
  rationale: string
  submit: SubmitReview
}) {
  const [fromOriginalClaimant, setFromOriginalClaimant] = useState(false)
  const [sameMaterial, setSameMaterial] = useState(false)
  const [proceedingKind, setProceedingKind] = useState<LegalHoldProceedingKind>('none')
  const [ccbClaimKind, setCcbClaimKind] = useState<'claim' | 'counterclaim'>('claim')
  const [commencedAt, setCommencedAt] = useState('')
  const [receivedAt, setReceivedAt] = useState('')
  const [selectedTargetIds, setSelectedTargetIds] = useState(() => targets.map(target => target.id))
  const assessment = hold.assessment
  function selectProceedingKind(value: LegalHoldProceedingKind) {
    setProceedingKind(value)
    if (value === 'none') {
      setCcbClaimKind('claim')
      setCommencedAt('')
      setReceivedAt('')
    }
  }
  return (
    <section className='space-y-2'>
      <h3 className='font-medium'>Court or Copyright Claims Board filing</h3>
      <pre className='whitespace-pre-wrap rounded bg-muted p-2 text-xs [overflow-wrap:anywhere]'>
        {JSON.stringify(hold.statement, null, 2)}
      </pre>
      {hold.guidance ? (
        <CopyrightStaffSubmissionGuidance
          kind='court_or_ccb_hold'
          guidance={hold.guidance}
        />
      ) : null}
      {!assessment ? (
        <LegalHoldAssessmentFields
          ccbClaimKind={ccbClaimKind}
          commencedAt={commencedAt}
          fromOriginalClaimant={fromOriginalClaimant}
          hold={hold}
          pending={pending}
          proceedingKind={proceedingKind}
          rationale={rationale}
          receivedAt={receivedAt}
          sameMaterial={sameMaterial}
          selectedTargetIds={selectedTargetIds}
          setCcbClaimKind={setCcbClaimKind}
          setCommencedAt={setCommencedAt}
          setFromOriginalClaimant={setFromOriginalClaimant}
          setProceedingKind={selectProceedingKind}
          setReceivedAt={setReceivedAt}
          setSameMaterial={setSameMaterial}
          setSelectedTargetIds={setSelectedTargetIds}
          submit={submit}
          targets={targets}
        />
      ) : assessment.qualifying && !assessment.resolved ? (
        <ReviewButtons
          pending={pending}
          canSubmit={rationale.length > 0}
          submit={submit}
          approve={() => resolveCopyrightLegalHold(assessment.id, 'proceeding_ended', rationale)}
          reject={() => resolveCopyrightLegalHold(assessment.id, 'dismissed', rationale)}
          heading='Active legal hold'
          description='Resolve this only after documented confirmation that the proceeding no longer blocks restoration.'
          approveLabel='Record proceeding ended'
          rejectLabel='Record dismissal'
        />
      ) : (
        <p className='text-sm text-muted-foreground'>
          {assessment.resolved
            ? 'Legal hold resolved.'
            : 'Filing does not qualify as a legal hold.'}
        </p>
      )}
    </section>
  )
}
