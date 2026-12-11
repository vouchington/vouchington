import { afterEach, describe, expect, it, vi } from 'vitest'
import { getProofDeadlineSettings } from '../post-proof'

describe('proof deadline settings', () => {
  afterEach(() => vi.unstubAllGlobals())
  it('loads configured staff deadline values using the caller signal', async () => {
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValue(Response.json({ defaultHours: 168, minimumHours: 72 }))
    vi.stubGlobal('fetch', fetch)
    const controller = new AbortController()
    await expect(getProofDeadlineSettings(controller.signal)).resolves.toEqual({
      defaultHours: 168,
      minimumHours: 72,
    })
    expect(fetch).toHaveBeenCalledWith(
      '/api/v1/reports/proof-deadline-settings',
      expect.objectContaining({ signal: controller.signal }),
    )
  })
})
