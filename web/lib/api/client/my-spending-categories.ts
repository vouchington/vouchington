'use client'

import { clientApi } from './instance'
import { listEntryIdempotency } from './list-entry-idempotency'
import { removeListEntry } from './remove-list-entry'
import type { ListResponse, SpendingCategoryResponseBody } from '@/types/api-responses'
import type {
  CreateMySpendingCategoryBody,
  SpendingCategory,
  UpdateMySpendingCategoryBody,
} from '@/types/my'
import { isMoney } from '@ts-shared/money'

export function createMySpendingCategory(
  body: CreateMySpendingCategoryBody,
): Promise<SpendingCategoryResponseBody> {
  if (!isMoney(body.amount)) throw new TypeError('amount must be valid money')
  const endpoint = '/api/v1/my/spending-categories'
  return listEntryIdempotency.run({ endpoint, body }, idempotencyKey =>
    clientApi.post<SpendingCategoryResponseBody>(endpoint, body, {
      headers: { 'Idempotency-Key': idempotencyKey },
    }),
  )
}

export function getMySpendingCategoriesClient(options?: {
  after?: string
  limit?: number
}): Promise<ListResponse<SpendingCategory>> {
  return clientApi.get<ListResponse<SpendingCategory>>('/api/v1/my/spending-categories', {
    searchParams: options,
  })
}

export function updateMySpendingCategory(
  id: string,
  body: UpdateMySpendingCategoryBody,
): Promise<SpendingCategoryResponseBody> {
  if (body.amount !== undefined && !isMoney(body.amount)) {
    throw new TypeError('amount must be valid money')
  }
  return clientApi.patch<SpendingCategoryResponseBody>(`/api/v1/my/spending-categories/${id}`, body)
}

export function deleteMySpendingCategory(id: string): Promise<void> {
  return removeListEntry(clientApi.delete(`/api/v1/my/spending-categories/${id}`))
}
