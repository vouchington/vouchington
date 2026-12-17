import { describe, expect, it, vi } from 'vitest'
import type { HerdrRun } from './herdr-client.mts'
import { launchCli } from './launch-services.mts'

const output = () => {
  const write = vi.fn<(text: string) => void>()
  return { out: write, err: write }
}

describe('./dev/servers', () => {
  it.each([['--unknown'], ['--focus', '--focus'], ['--help'], ['-h']])(
    'does not prepare or touch herdr for %j',
    (...args) => {
      const prepare = vi.fn<() => number>(() => 0)
      const herdr = vi.fn<HerdrRun>(() => ({}))
      launchCli(args, { prepare, herdr, isMain: () => false, env: { HERDR_ENV: '1' }, ...output() })
      expect(prepare).not.toHaveBeenCalled()
      expect(herdr).not.toHaveBeenCalled()
    },
  )

  it('fails with a clear message outside herdr', () => {
    const io = output()
    const prepare = vi.fn<() => number>(() => 0)
    expect(launchCli([], { prepare, isMain: () => false, env: {}, ...io })).toBe(1)
    expect(io.out.mock.calls.flat().join('')).toContain('Run ./dev/servers from a herdr pane')
    expect(prepare).not.toHaveBeenCalled()
  })

  it('does not touch herdr when preparation fails', () => {
    const herdr = vi.fn<HerdrRun>(() => ({}))
    expect(
      launchCli([], {
        prepare: () => 3,
        herdr,
        isMain: () => false,
        env: { HERDR_ENV: '1' },
        ...output(),
      }),
    ).toBe(3)
    expect(herdr).not.toHaveBeenCalled()
  })

  it('reports a herdr failure', () => {
    const io = output()
    const herdr: HerdrRun = () => {
      throw new Error('socket closed')
    }
    expect(
      launchCli([], {
        prepare: () => 0,
        herdr,
        isMain: () => false,
        env: { HERDR_ENV: '1' },
        ...io,
      }),
    ).toBe(1)
    expect(io.out.mock.calls.flat().join('')).toContain('socket closed')
  })

  it('refuses in the main checkout before preparing or touching herdr', () => {
    const io = output()
    const prepare = vi.fn<() => number>(() => 0)
    const herdr = vi.fn<HerdrRun>(() => ({}))
    expect(
      launchCli([], { prepare, herdr, isMain: () => true, env: { HERDR_ENV: '1' }, ...io }),
    ).toBe(1)
    expect(io.out.mock.calls.flat().join('')).toContain('herdr worktree create')
    expect(prepare).not.toHaveBeenCalled()
    expect(herdr).not.toHaveBeenCalled()
  })
})
