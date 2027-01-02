import { logger } from '@ts-shared/utils/logger'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { loadServerMessages } from '../load-server-messages'
import { webSelectorsForPath } from '../localization-selectors'

const { mockGetBatch, mockHeadersGet } = vi.hoisted(() => ({
  mockGetBatch: vi.fn<VitestLooseMock>(),
  mockHeadersGet: vi.fn<VitestLooseMock>(),
}))

function localizationBatch(title: string, ttlSeconds = 60) {
  return {
    contract: 'v1' as const,
    revision: `revision-${title}`,
    ttlSeconds,
    messages: { 'nav.home': title },
  }
}

async function flushPromises(): Promise<void> {
  await Promise.resolve()
  await Promise.resolve()
  await Promise.resolve()
}

vi.mock(import('next/headers'), () => ({
  headers: vi.fn<VitestLooseMock>(async () => ({ get: mockHeadersGet })),
}))

vi.mock(import('@/lib/api/server/localization'), () => ({
  getWebLocalizationBatch: mockGetBatch,
}))

describe('loadServerMessages with a batch that has no messages', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'))
    mockGetBatch.mockReset()
  })

  afterEach(() => {
    vi.restoreAllMocks()
    vi.useRealTimers()
  })

  it('logs an empty first batch without its path and asks again on the next render', async () => {
    const logError = vi.spyOn(logger, 'error').mockReturnValue(undefined)
    mockHeadersGet.mockReturnValue('/communities/invite/secret-code')
    mockGetBatch
      .mockResolvedValueOnce({ ...localizationBatch('old'), messages: {} })
      .mockResolvedValueOnce(localizationBatch('Plans'))

    await expect(loadServerMessages('fr')).resolves.toEqual({})
    expect(mockGetBatch).toHaveBeenCalledTimes(1)
    expect(logError).toHaveBeenCalledExactlyOnceWith('Localization batch was empty', {
      event: 'localization_batch_empty',
      locale: 'fr',
      selectors: webSelectorsForPath('/communities/invite/another-code'),
      revision: 'revision-old',
    })
    expect(JSON.stringify(logError.mock.calls)).not.toContain('secret-code')
    await expect(loadServerMessages('fr')).resolves.toEqual({ nav: { home: 'Plans' } })
  })

  it('keeps the last good catalog when a refresh comes back empty', async () => {
    const logError = vi.spyOn(logger, 'error').mockReturnValue(undefined)
    mockHeadersGet.mockReturnValue('/plans')
    mockGetBatch
      .mockResolvedValueOnce(localizationBatch('Plans', 1))
      .mockResolvedValueOnce({ ...localizationBatch('old'), messages: {} })

    await loadServerMessages('da')
    vi.advanceTimersByTime(1000)
    await loadServerMessages('da')
    await flushPromises()
    expect(logError).toHaveBeenCalledTimes(1)
    await expect(loadServerMessages('da')).resolves.toEqual({ nav: { home: 'Plans' } })
    expect(mockGetBatch).toHaveBeenCalledTimes(2)
  })
})
