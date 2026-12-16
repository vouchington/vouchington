import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { dataRequestPubSub } from '@data-stores/valkey-pubsub'
import { createDataRequest, getDataRequestById } from '@services/account-data-requests'
import { emails } from '@queues/emails/queues'
import { createTestUser } from '@voucha/test-helpers'
import { sentryCaptureExceptionMock } from '../../../test-helpers/vitest.setup.sentry-mock.mts'
import { processExportRequest } from './account-data-requests.mts'

// Only the external S3 provider call is replaced; the database, queues, files and zip are real.
const mockS3Send = vi.hoisted(() => vi.fn<(...args: unknown[]) => Promise<unknown>>())
vi.mock<typeof import('@modules/aws')>(import('@modules/aws'), async importOriginal => ({
  ...(await importOriginal<typeof import('@modules/aws')>()),
  S3ImagesClient: { send: mockS3Send } as unknown as typeof import('@modules/aws').S3ImagesClient,
}))

describe('processExportRequest notification failure', () => {
  let tempRoot: string | undefined

  beforeEach(() => {
    mockS3Send.mockReset()
    mockS3Send.mockResolvedValue({})
    sentryCaptureExceptionMock.mockClear()
    vi.spyOn(dataRequestPubSub, 'publish')
  })
  afterEach(async () => {
    vi.restoreAllMocks()
    if (tempRoot) await rm(tempRoot, { recursive: true, force: true })
  })

  it('reports the failed notification enqueue and keeps the export ready', async () => {
    const subject = await createTestUser()
    const request = await createDataRequest(subject.id, subject.id)
    tempRoot = await mkdtemp(join(tmpdir(), 'voucha-export-test-'))
    vi.spyOn(emails, 'add').mockRejectedValue(new Error('queue unavailable'))

    await expect(
      processExportRequest(request.id, subject.id, request.processing_attempt_id, true, tempRoot),
    ).resolves.toBeUndefined()

    expect((await getDataRequestById(subject.id, subject.id, request.id))?.status).toBe('ready')
    expect(sentryCaptureExceptionMock).toHaveBeenCalledWith(
      expect.objectContaining({
        message: 'Data export ready notification failed',
        cause: expect.objectContaining({ message: 'queue unavailable' }),
      }),
      expect.anything(),
    )
  })
})
