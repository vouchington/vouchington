'use client'

import { ApiError, parseErrorResponseBody } from '@vouchington/api-client'
import { postProofFileRejection } from '@/lib/posts/proof-file'
import { authRecoveryFetch } from './auth-recovery-fetch'
import { clientApi } from './instance'

export interface PostProofStatus {
  hasProof: boolean
  proofId: string | null
  proofFacts: string | null
  canVerify: boolean
  proofRequestedUntil: string | null
  proofVerified: boolean
  legalHold: boolean
}

export function getPostProof(postId: string, signal?: AbortSignal) {
  return clientApi.get<PostProofStatus>(`/api/v1/posts/${postId}/proof`, { signal })
}

export async function uploadPostProof(postId: string, file: File) {
  const rejection = postProofFileRejection(file)
  if (rejection === 'empty' || rejection === 'oversized')
    throw new Error('Choose a file no larger than 1 MiB.')
  if (rejection === 'unsupported') throw new Error('Choose a PNG, JPEG, or PDF file.')
  const bytes = new Uint8Array(await file.arrayBuffer())
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  await clientApi.post(`/api/v1/posts/${postId}/proof`, { contentBase64: btoa(binary) })
}

export async function removePostProof(postId: string) {
  await clientApi.delete(`/api/v1/posts/${postId}/proof`)
}

export async function verifyPostProof(postId: string, proofId: string) {
  await clientApi.post(`/api/v1/posts/${postId}/proof/verify`, { proofId })
}

export async function placePostProofHold(postId: string, caseReference: string) {
  await clientApi.post(`/api/v1/posts/${postId}/proof/hold`, { caseReference })
}

export async function liftPostProofHold(postId: string) {
  await clientApi.delete(`/api/v1/posts/${postId}/proof/hold`)
}

export async function requestPostProof(reportId: string, deadline: string) {
  await clientApi.post(`/api/v1/reports/${reportId}/proof-request`, { deadline })
}

export async function downloadPostProof(
  postId: string,
): Promise<{ file: Blob; filename: string; proofId: string }> {
  const response = await authRecoveryFetch(`/api/v1/posts/${postId}/proof/file`, {
    method: 'GET',
    credentials: 'same-origin',
    signal: AbortSignal.timeout(30_000),
  })
  if (!response.ok) {
    throw new ApiError(
      'Proof download failed',
      response.status,
      await parseErrorResponseBody(response),
    )
  }
  const disposition = response.headers.get('Content-Disposition') ?? ''
  const extension = /filename="proof\.(png|jpg|pdf|bin)"/i.exec(disposition)?.[1] ?? 'bin'
  const proofId = response.headers.get('X-Proof-Id')
  if (!proofId) throw new Error('Proof download is missing its attachment ID')
  return { file: await response.blob(), filename: `proof.${extension}`, proofId }
}

export function getProofDeadlineSettings(signal?: AbortSignal) {
  return clientApi.get<{ defaultHours: number; minimumHours: number }>(
    '/api/v1/reports/proof-deadline-settings',
    { signal },
  )
}
