'use client'

import { clientApi } from './instance'
import { removeListEntry } from './remove-list-entry'
import type { IndividualCardResponseBody } from '@/types/api-responses'
import type { CreateMyCardBody, UpdateMyCardBody } from '@/types/my-cards'

export function createMyCard(
  body: CreateMyCardBody,
  idempotencyKey: string,
): Promise<IndividualCardResponseBody> {
  return clientApi.post<IndividualCardResponseBody>('/api/v1/my/cards', body, {
    headers: { 'Idempotency-Key': idempotencyKey },
  })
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
