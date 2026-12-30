import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, onTestFinished } from 'vitest'
import { parse } from 'yaml'
import { areaCoverageRules } from './coverage-area-rules.mts'

const rules = join(import.meta.dirname, 'coverage-area-rules.mts')
const source = [
  'export function classify(',
  '  label: string,',
  ') {',
  '  /* v8 ignore next */',
  "  if (!label) throw new Error('invalid')",
  "  if (label === 'a') {",
  '    return 1',
  '  }',
  '  return 2',
  '}',
].join('\n')

function fixture() {
  const cwd = mkdtempSync(join(tmpdir(), 'bun-backend-coverage-'))
  onTestFinished(() => rmSync(cwd, { recursive: true, force: true }))
  const git = (...args: string[]) =>
    execFileSync('git', [
      '-C',
      cwd,
      '-c',
      'user.name=Fixture',
      '-c',
      'user.email=test@example.org',
      ...args,
    ])
  git('init', '-q')
  mkdirSync(join(cwd, 'backend/scripts'), { recursive: true })
  const write = (name: string, text: string) => writeFileSync(join(cwd, name), text)
  write('backend/unchanged.mts', source)
  git('add', 'backend')
  git('commit', '-qm', 'base')
  write('backend/classify.mts', source)
  write('backend/barrel.mts', "export * from './classify.mts'\n")
  write('backend/[id].mts', "export * from './classify.mts'\n")
  write('backend/i.mts', source)
  write('backend/broken.mts', 'export const broken = )\n')
  write('backend/ignored.mts', `/* v8 ignore file */\n${source}`)
  write('backend/absent.mts', source)
  write('backend/scripts/excluded.mts', source)
  git('add', 'backend')
  git('commit', '-qm', 'head')
  mkdirSync(join(cwd, 'coverage-artifacts'))
  const file = join(cwd, 'coverage-artifacts/lcov.info')
  const report =
    'SF:backend/classify.mts\nDA:2,0\nDA:5,0\nDA:6,2\nDA:9,1\nLF:4\nLH:2\nend_of_record\n'
  writeFileSync(file, report)
  const run = () =>
    spawnSync('node', [rules, 'backend', 'HEAD^', 'HEAD'], { cwd, encoding: 'utf8' })
  return { cwd, file, write, run, report }
}

describe('backend Bun coverage without a Vitest producer', () => {
  it('adds only zero-line V8 records to an existing trial report', () => {
    const { cwd, write, report } = fixture()
    const script = join(import.meta.dirname, 'bun-store-empty-coverage.mts')
    const run = () => spawnSync('node', [script], { cwd, encoding: 'utf8' })
    mkdirSync(join(cwd, 'coverage'))
    const file = 'coverage/lcov.info'
    write(file, 'TN:no-producers\n')
    expect(run().status).toBe(1)
    expect(readFileSync(join(cwd, file), 'utf8')).toBe('TN:no-producers\n')

    write(file, report)
    expect(run().status).toBe(0)
    const result = readFileSync(join(cwd, file), 'utf8')
    expect(result.startsWith(report)).toBe(true)
    const added = result.slice(report.length)
    expect(added).toContain('SF:backend/barrel.mts\n')
    expect(added).toContain('LF:0\n')
    expect(added).not.toContain('DA:')
    expect(added).not.toContain('SF:backend/absent.mts')
    expect(added).not.toContain('SF:backend/broken.mts')
  })

  it('maps a literal bracketed path independently of a dirty glob match', () => {
    const { file, run, write } = fixture()
    write('backend/i.mts', 'export const changed = true\n')
    const report = 'SF:backend/[id].mts\nDA:1,1\nLF:1\nLH:1\nend_of_record\n'
    writeFileSync(file, report)
    expect(run().status).toBe(0)
    expect(readFileSync(file, 'utf8')).toBe('SF:backend/[id].mts\nLF:0\nLH:0\nend_of_record\n')

    write('backend/[id].mts', 'export const changed = true\n')
    writeFileSync(file, report)
    expect(run().status).toBe(1)
    expect(readFileSync(file, 'utf8')).toBe(report)
  })

  it('matches a mixed report for an empty line map and keeps evidence when V8 omits a file', () => {
    const { file, report, run } = fixture()
    const barrel = 'SF:backend/barrel.mts\nDA:1,1\nLF:1\nLH:1\nend_of_record\n'
    const empty = 'SF:backend/barrel.mts\nLF:0\nLH:0\nend_of_record\n'
    const vitest = 'SF:backend/barrel.mts\nLF:0\nLH:0\nBRF:0\nBRH:0\nend_of_record\n'
    const omitted = report.replace('classify', 'ignored') + report.replace('classify', 'broken')

    writeFileSync(file, barrel + vitest)
    expect(run().status).toBe(0)
    expect(readFileSync(file, 'utf8')).toBe(empty + vitest)

    writeFileSync(file, barrel + omitted)
    expect(run().status).toBe(0)
    expect(readFileSync(file, 'utf8')).toBe(empty + omitted)
  })

  it('keeps only executable lines, fills a missing return and preserves real hits', () => {
    const { cwd, file, report, run } = fixture()
    const late = join(cwd, 'coverage-artifacts/second/lcov.info')
    mkdirSync(join(cwd, 'coverage-artifacts/second'))
    const hit = 'SF:backend/classify.mts\nDA:7,1\nLF:1\nLH:1\nend_of_record\n'
    writeFileSync(late, hit)
    const untouched = ['ignored', 'scripts/excluded', 'unchanged']
      .map(name => report.replace('classify', name))
      .join('')
    writeFileSync(file, report + untouched)
    const result = run()
    expect(result.status).toBe(0)
    // Only the real reports should reach either checker. The zero-hit provider's
    // branch and function data are not observations from this test run.
    expect(parse(result.stdout)).toEqual(
      areaCoverageRules('backend', 'HEAD^', 'HEAD', [
        'coverage-artifacts/lcov.info',
        'coverage-artifacts/second/lcov.info',
      ]),
    )
    expect(readFileSync(file, 'utf8')).toBe(
      `SF:backend/classify.mts\nDA:7,0\nDA:6,2\nDA:9,1\nLF:3\nLH:2\nend_of_record\n${untouched}`,
    )
    expect(readFileSync(late, 'utf8')).toBe(hit)
  })

  it('never changes the report using a stale checkout', () => {
    const { file, report, run, write } = fixture()
    write('backend/classify.mts', 'export const replacement = 1\n')
    expect(run().status).toBe(1)
    expect(readFileSync(file, 'utf8')).toBe(report)
  })
})
