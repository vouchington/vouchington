import { isUUID } from '@ts-shared/utils/validation-core'
import { cache } from 'react'
import { serverApi } from './instance'
import { returnNullForMissingEntity } from '@vouchington/api-client'
import type {
  CopyrightEmailIntakeQueuePage,
  CopyrightNoticeDetail,
  CopyrightNoticesPage,
  CopyrightParticipantNoticeDetail,
  CopyrightStaffQueuePage,
} from '@/types/copyright-notices'
import type { CopyrightJurisdictionAvailabilityResponse } from '@/types/copyright-eu'

export async function getCopyrightJurisdictionAvailabilityServer(): Promise<CopyrightJurisdictionAvailabilityResponse> {
  return serverApi.get<CopyrightJurisdictionAvailabilityResponse>(
    '/api/v1/copyright-jurisdiction-availability',
  )
}

export const getCopyrightNotices = cache(
  async (options?: { after?: string; limit?: number }): Promise<CopyrightNoticesPage> => {
    return serverApi.get<CopyrightNoticesPage>('/api/v1/copyright-notices', {
      searchParams: { after: options?.after, limit: options?.limit },
    })
  },
)

export const getCopyrightNoticeServer = cache(
  async (id: string): Promise<CopyrightNoticeDetail | null> => {
    if (!isUUID(id)) return null
    const response = await returnNullForMissingEntity(
      serverApi.get<{ copyright_notice: CopyrightNoticeDetail }>(`/api/v1/copyright-notices/${id}`),
    )
    return response?.copyright_notice ?? null
  },
)

export const getCopyrightParticipantNoticeServer = cache(
  async (id: string): Promise<CopyrightParticipantNoticeDetail | null> => {
    if (!isUUID(id)) return null
    const response = await returnNullForMissingEntity(
      serverApi.get<{ copyright_notice: CopyrightParticipantNoticeDetail }>(
        `/api/v1/copyright-notices/${id}/participant`,
      ),
      { nullStatusCodes: [403, 404] },
    )
    return response?.copyright_notice ?? null
  },
)

export const getCopyrightReviewQueue = cache(async (): Promise<CopyrightStaffQueuePage> => {
  return serverApi.get<CopyrightStaffQueuePage>('/api/v1/copyright-notices/review-queue')
})

export const getCopyrightEmailIntakeReviewQueue = cache(
  async (): Promise<CopyrightEmailIntakeQueuePage> => {
    return serverApi.get<CopyrightEmailIntakeQueuePage>(
      '/api/v1/copyright-email-intakes/review-queue',
    )
  },
)
