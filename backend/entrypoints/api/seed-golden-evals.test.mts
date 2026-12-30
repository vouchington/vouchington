import { describe, expect, it, vi } from 'vitest'
import { loadGoldenEvalsAfterReset, runGoldenEvalSeed } from './seed-golden-evals.mts'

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

describe('golden eval load after a schema reset', () => {
  it('reports the inserted count', async () => {
    using output = vi.spyOn(process.stdout, 'write').mockReturnValue(true)
    await loadGoldenEvalsAfterReset(() => Promise.resolve(38))
    expect(output).toHaveBeenCalledWith('Golden eval cases inserted: 38\n')
  })

  it('reports a failed load with its error and does not throw', async () => {
    using errors = vi.spyOn(console, 'error').mockReturnValue()
    const failure = new Error('Missing classifier')
    const report = vi.fn<(err: Error) => void>()
    await expect(
      loadGoldenEvalsAfterReset(() => Promise.reject(failure), report),
    ).resolves.toBeUndefined()
    expect(report).toHaveBeenCalledWith(failure)
    expect(errors).toHaveBeenCalledWith(
      expect.stringContaining('Golden eval sets were NOT loaded'),
      failure,
    )
  })
})
