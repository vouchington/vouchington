import assert from 'http-assert'
import { isEmailAddress } from '@ts-shared/utils/validation-core'
import type { CopyrightJurisdiction } from './types.mts'
const JURISDICTIONS = new Set<CopyrightJurisdiction>(['us_dmca'])
export function parseNoticeFields(body: Record<string, unknown>) {
  const jurisdiction = body.jurisdiction
  const claimantDisplayName = body.claimant_display_name
  const claimantContact = body.claimant_contact
  const claimantEmail = body.claimant_email
  const workDescription = body.work_description
  const goodFaithBelief = body.has_good_faith_belief
  const accuracyAuthorityUnderPenaltyOfPerjury =
    body.has_accuracy_authority_under_penalty_of_perjury
  const electronicSignature = body.electronic_signature
  assert(JURISDICTIONS.has(jurisdiction as CopyrightJurisdiction), 422, 'jurisdiction is required')
  assert(
    claimantDisplayName === null || boundedString(claimantDisplayName, 200),
    422,
    'Invalid claimant_display_name',
  )
  assert(boundedString(claimantContact, 4096), 422, 'claimant_contact is required')
  assert(
    boundedString(claimantEmail, 254) && isEmailAddress(claimantEmail),
    422,
    'claimant_email must be a valid email address',
  )
  assert(boundedString(workDescription, 50_000), 422, 'work_description is required')
  assert(goodFaithBelief === true, 422, 'has_good_faith_belief must be accepted')
  assert(
    accuracyAuthorityUnderPenaltyOfPerjury === true,
    422,
    'has_accuracy_authority_under_penalty_of_perjury must be accepted',
  )
  assert(boundedString(electronicSignature, 500), 422, 'electronic_signature is required')
  return {
    jurisdiction: jurisdiction as CopyrightJurisdiction,
    claimantDisplayName: claimantDisplayName as string | null,
    claimantContact,
    claimantEmail,
    workDescription,
    goodFaithBelief,
    accuracyAuthorityUnderPenaltyOfPerjury,
    electronicSignature,
  }
}
export function boundedString(value: unknown, maxLength: number): value is string {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= maxLength
}
