import { ApiError } from '@vouchington/api-client'
import type { MembershipResponseBody } from '@/types/api-responses'
import { serverApi } from './instance'

export interface CheckoutPageProps {
  searchParams: Promise<{ checkout?: string | string[]; session_id?: string | string[] }>
}

export async function confirmCheckout(
  flow: 'membership' | 'identity',
  searchParams: CheckoutPageProps['searchParams'],
) {
  const { checkout, session_id } = await searchParams
  if (checkout !== 'success' || typeof session_id !== 'string' || !session_id) return null
  try {
    return await serverApi.post<{ pending: boolean; overview?: MembershipResponseBody }>(
      '/api/v1/my/checkout-confirmation',
      {
        flow,
        session_id,
      },
    )
  } catch (err) {
    if (err instanceof ApiError && (err.status === 400 || err.status === 404 || err.status === 422))
      return { pending: false, overview: undefined }
    throw err
  }
}
