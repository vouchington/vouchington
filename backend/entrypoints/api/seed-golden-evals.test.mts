import { describe, expect, it, vi } from 'vitest'
import { runGoldenEvalSeed } from './seed-golden-evals.mts'

describe('golden eval seed command', () => {
  it('reports the inserted count and closes PostgreSQL', async () => {
    const disconnect = vi.fn<() => Promise<void>>().mockResolvedValue(undefined)
    using output = vi.spyOn(process.stdout, 'write').mockReturnValue(true)
    await runGoldenEvalSeed(() => Promise.resolve(38), disconnect)
    expect(output).toHaveBeenCalledWith('Golden eval cases inserted: 38\n')
    expect(disconnect).toHaveBeenCalledOnce()
  })

  it('propagates a failed seed and still closes PostgreSQL', async () => {
    const disconnect = vi.fn<() => Promise<void>>().mockResolvedValue(undefined)
    const failure = new Error('Missing classifier')
    await expect(runGoldenEvalSeed(() => Promise.reject(failure), disconnect)).rejects.toBe(failure)
    expect(disconnect).toHaveBeenCalledOnce()
  })
})
