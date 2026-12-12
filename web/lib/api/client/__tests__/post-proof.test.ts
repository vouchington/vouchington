import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '@vouchington/api-client'
import { postProofFileRejection } from '@/lib/posts/proof-file'
import {
  downloadPostProof,
  getPostProof,
  liftPostProofHold,
  placePostProofHold,
  removePostProof,
  requestPostProof,
  uploadPostProof,
  verifyPostProof,
} from '../post-proof'

const postId = '019f0000-0000-7000-8000-000000000001'
const reportId = '019f0000-0000-7000-8000-000000000002'
const proofId = '019f0000-0000-7000-8000-000000000003'
const proofPath = `/api/v1/posts/${postId}/proof`

function mockTransport() {
  const fetch = vi.fn<typeof globalThis.fetch>(async (input, init) => {
    const path = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    if (path === proofPath && (init?.method ?? 'GET') === 'GET') {
      return Response.json({
        hasProof: true,
        proofId,
        canVerify: true,
        proofRequestedUntil: null,
        proofVerified: false,
        legalHold: false,
      })
    }
    return new Response(null, { status: 204 })
  })
  vi.stubGlobal('fetch', fetch)
  return fetch
}

describe('post proof API', () => {
  afterEach(() => vi.unstubAllGlobals())
  it('reads private status with the caller signal', async () => {
    const fetch = mockTransport()
    const controller = new AbortController()
    await expect(getPostProof(postId, controller.signal)).resolves.toMatchObject({
      hasProof: true,
      proofId,
    })
    expect(fetch).toHaveBeenCalledWith(
      proofPath,
      expect.objectContaining({ signal: controller.signal }),
    )
  })

  it('uploads base64-encoded bytes', async () => {
    const fetch = mockTransport()
    const file = {
      size: 5,
      type: 'application/pdf',
      arrayBuffer: async () => new Uint8Array([0, 1, 2, 254, 255]).buffer,
    } as File
    await uploadPostProof(postId, file)
    expect(fetch).toHaveBeenCalledWith(
      proofPath,
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ contentBase64: 'AAEC/v8=' }),
      }),
    )
  })

  it.each([
    { size: 0, type: 'application/pdf' },
    { size: 1024 * 1024 + 1, type: 'image/jpeg' },
    { size: 1, type: 'text/html' },
  ])('rejects a browser-invalid file before upload: %o', async file => {
    const fetch = mockTransport()
    expect(postProofFileRejection(file)).not.toBeNull()
    await expect(uploadPostProof(postId, file as File)).rejects.toBeInstanceOf(Error)
    expect(fetch).not.toHaveBeenCalled()
  })

  it('uploads a file at the 1 MiB limit', async () => {
    const fetch = mockTransport()
    const file = {
      size: 1024 * 1024,
      type: 'image/png',
      arrayBuffer: async () => new Uint8Array([1, 2]).buffer,
    } as File
    expect(postProofFileRejection(file)).toBeNull()
    await uploadPostProof(postId, file)
    expect(fetch).toHaveBeenCalledWith(proofPath, expect.objectContaining({ method: 'POST' }))
  })

  it('sends proof removal, verification, hold and request mutations', async () => {
    const fetch = mockTransport()
    await removePostProof(postId)
    await verifyPostProof(postId, proofId)
    await placePostProofHold(postId, 'Matter 123')
    await liftPostProofHold(postId)
    await requestPostProof(reportId, '2026-12-31T12:00:00.000Z')
    expect(fetch).toHaveBeenCalledWith(proofPath, expect.objectContaining({ method: 'DELETE' }))
    expect(fetch).toHaveBeenCalledWith(
      `${proofPath}/verify`,
      expect.objectContaining({ method: 'POST', body: JSON.stringify({ proofId }) }),
    )
    expect(fetch).toHaveBeenCalledWith(
      `${proofPath}/hold`,
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ caseReference: 'Matter 123' }),
      }),
    )
    expect(fetch).toHaveBeenCalledWith(
      `${proofPath}/hold`,
      expect.objectContaining({ method: 'DELETE' }),
    )
    expect(fetch).toHaveBeenCalledWith(
      `/api/v1/reports/${reportId}/proof-request`,
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ deadline: '2026-12-31T12:00:00.000Z' }),
      }),
    )
  })

  it.each([
    ['attachment; filename="proof.pdf"', 'proof.pdf'],
    ['attachment; filename="proof.exe"', 'proof.bin'],
    [null, 'proof.bin'],
  ])('downloads the file with a safe filename for %s', async (disposition, filename) => {
    const headers = new Headers()
    headers.set('X-Proof-Id', proofId)
    if (disposition) headers.set('Content-Disposition', disposition)
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValue(new Response('proof bytes', { headers }))
    vi.stubGlobal('fetch', fetch)
    const result = await downloadPostProof(postId)
    expect(result.filename).toBe(filename)
    expect(result.proofId).toBe(proofId)
    expect(await result.file.text()).toBe('proof bytes')
    expect(fetch).toHaveBeenCalledWith(
      `${proofPath}/file`,
      expect.objectContaining({
        method: 'GET',
        credentials: 'same-origin',
        signal: expect.any(AbortSignal),
      }),
    )
  })

  it('rejects a download without an attachment identity', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof globalThis.fetch>().mockResolvedValue(new Response('proof')),
    )
    await expect(downloadPostProof(postId)).rejects.toBeInstanceOf(Error)
  })

  it('propagates structured download errors', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn<typeof globalThis.fetch>()
        .mockResolvedValue(
          Response.json({ code: 'FORBIDDEN', message: 'Forbidden' }, { status: 403 }),
        ),
    )
    const error = await downloadPostProof(postId).catch((err: unknown) => err)
    expect(error).toBeInstanceOf(ApiError)
    expect(error).toMatchObject({ status: 403 })
  })
})
