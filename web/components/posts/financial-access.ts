import type { MyExperienceSubjectsResponseBody } from '@/types/api-responses'

/** A member with an account who has not allowed the owner into their financial profile. */
export function isAwaitingFinancialAccess(
  subjectOptions: MyExperienceSubjectsResponseBody['results'],
  individualId: string | undefined,
): boolean {
  return subjectOptions.some(
    subject => subject.individual_id === individualId && subject.awaiting_financial_access,
  )
}
