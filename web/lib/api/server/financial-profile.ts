import { cache } from 'react'
import type {
  FinancialProfileResponseBody,
  MyExperienceSubjectsResponseBody,
} from '@/types/api-responses'
import { serverApi } from './instance'

type HeaderOptions = { headers?: Record<string, string> }

export const getMyFinancialProfile = cache(
  async (
    options?: HeaderOptions & { subjectIndividualId?: string },
  ): Promise<FinancialProfileResponseBody> =>
    serverApi.get<FinancialProfileResponseBody>(
      '/api/v1/my/financial-profile',
      options?.subjectIndividualId
        ? {
            headers: options.headers,
            searchParams: { subject_individual_id: options.subjectIndividualId },
          }
        : options,
    ),
)

export const getMyExperienceSubjects = cache(
  async (options?: HeaderOptions): Promise<MyExperienceSubjectsResponseBody> =>
    serverApi.get<MyExperienceSubjectsResponseBody>('/api/v1/my/experience-subjects', options),
)
