'use client'

import { clientApi } from './instance'
import { listEntryIdempotency } from './list-entry-idempotency'
import { removeListEntry } from './remove-list-entry'
import type { IndividualCardResponseBody } from '@/types/api-responses'
import type { CreateMyCardBody, UpdateMyCardBody } from '@/types/my-cards'

export function createMyCard(body: CreateMyCardBody): Promise<IndividualCardResponseBody> {
  const endpoint = '/api/v1/my/cards'
  return listEntryIdempotency.run({ endpoint, body }, idempotencyKey =>
    clientApi.post<IndividualCardResponseBody>(endpoint, body, {
      headers: { 'Idempotency-Key': idempotencyKey },
    }),
  )
}

export function updateMyCard(
  id: string,
  body: UpdateMyCardBody,
): Promise<IndividualCardResponseBody> {
  return clientApi.patch<IndividualCardResponseBody>(`/api/v1/my/cards/${id}`, body)
}

export function deleteMyCard(id: string): Promise<void> {
  return removeListEntry(clientApi.delete(`/api/v1/my/cards/${id}`))
}
