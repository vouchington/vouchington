import { describe, expect, it, vi } from 'vitest'
import { runChecks } from './run-no-mistakes.mts'

const generate = ['run', 'db:no-mistakes-catalog']
const check = ['exec', 'no-mistakes', '--timeout', '180', '--lock-timeout', '55', 'check']
const staticCheck = [...check, '--skip', 'requires:schemaCatalogPath']

describe('no-mistakes local checks', () => {
  it('runs only static checks without a database and forwards arguments', () => {
    const run = vi.fn<(args: string[]) => number>(() => 1)
    expect(runChecks(['--json'], false, run)).toBe(1)
    expect(run.mock.calls).toEqual([[[...staticCheck, '--json']]])
  })

  it('generates the catalog before checking all rules', () => {
    const run = vi.fn<(args: string[]) => number>(() => 0)
    expect(runChecks([], true, run)).toBe(0)
    expect(run.mock.calls).toEqual([[generate], [check]])
  })

  it('reports static findings after generation fails and preserves the failure', () => {
    const run = vi.fn<(args: string[]) => number>(() => 0).mockReturnValueOnce(2)
    expect(runChecks([], true, run)).toBe(2)
    expect(run.mock.calls).toEqual([[generate], [staticCheck]])
  })

  it('skips the catalog-only run without a database', () => {
    const run = vi.fn<(args: string[]) => number>(() => 0)
    expect(runChecks(['--catalog-only'], false, run)).toBe(0)
    expect(run).not.toHaveBeenCalled()
  })

  it('never checks a stale catalog after generation fails', () => {
    const run = vi.fn<(args: string[]) => number>(() => 1)
    expect(runChecks(['--catalog-only'], true, run)).toBe(1)
    expect(run.mock.calls).toEqual([[generate]])
  })

  it('returns the catalog check status to the caller', () => {
    const run = vi.fn<(args: string[]) => number>(() => 1).mockReturnValueOnce(0)
    expect(runChecks(['--catalog-only'], true, run)).toBe(1)
    expect(run.mock.calls).toEqual([
      [generate],
      [[...check, '--only', 'requires:schemaCatalogPath']],
    ])
  })
})
