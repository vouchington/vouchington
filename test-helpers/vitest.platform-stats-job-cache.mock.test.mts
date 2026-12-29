import { GlideClient } from '@valkey/valkey-glide'
import { describe, expect, it, vi } from 'vitest'
import { jobPlatformStatsCache } from './bun-test/platform-stats-job-cache.mts'

vi.mock<typeof import('@valkey/valkey-glide')>(import('@valkey/valkey-glide'), async load => ({
  ...(await load()),
  GlideClient: { createClient: vi.fn<VitestLooseMock>() } as never,
}))

function client(failure?: Error) {
  const fake = {
    flushall: vi.fn<VitestLooseMock>(async () => {
      if (failure) throw failure
    }),
    scriptFlush: vi.fn<VitestLooseMock>(),
    configResetStat: vi.fn<VitestLooseMock>(),
    close: vi.fn<VitestLooseMock>(),
  }
  vi.mocked(GlideClient.createClient).mockResolvedValue(fake as never)
  return fake
}

describe('platform-stats job cache', () => {
  it('hands each file an emptied server with zeroed counts and leaves it running', async () => {
    const fake = client()
    const cache = await jobPlatformStatsCache('redis://127.0.0.1:43210')()
    expect(GlideClient.createClient).toHaveBeenLastCalledWith({
      addresses: [{ host: '127.0.0.1', port: 43210 }],
    })
    expect(fake.flushall).toHaveBeenCalledOnce()
    expect(fake.scriptFlush).toHaveBeenCalledOnce()
    expect(fake.configResetStat).toHaveBeenCalledOnce()
    expect(fake.close).toHaveBeenCalledOnce()
    expect(cache.url).toBe('redis://127.0.0.1:43210')
    cache.close()
    expect(fake.flushall).toHaveBeenCalledOnce()
  })

  it('closes its connection and refuses the file when the server cannot be emptied', async () => {
    const failure = new Error('unreachable')
    const fake = client(failure)
    await expect(jobPlatformStatsCache('redis://127.0.0.1:43210')()).rejects.toBe(failure)
    expect(fake.close).toHaveBeenCalledOnce()
  })
})
