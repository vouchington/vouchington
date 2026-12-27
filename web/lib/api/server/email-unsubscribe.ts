import { ApiError } from '@vouchington/api-client'
import { serverApi } from './instance'

import { unsubscribeRequestError, type EmailCategory } from '../email-unsubscribe'

export async function previewEmailUnsubscribe(token: string): Promise<EmailCategory | null> {
  if (!token || token.length > 1024) return null
  try {
    const { category } = await serverApi.post<{ category: EmailCategory }>(
      '/api/v1/email-unsubscribe/preview',
      { token },
    )
    return category
  } catch (err) {
    if (err instanceof ApiError && err.status === 400) return null
    throw unsubscribeRequestError(err)
  }
}
