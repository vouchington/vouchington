import { execFileSync } from 'node:child_process'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, onTestFinished } from 'vitest'

describe('native V8 conversion', () => {
  it('counts executed and missed native statements without counting comments or blank lines', async () => {
    const cwd = await mkdtemp(join(tmpdir(), 'native-coverage-'))
    onTestFinished(() => rm(cwd, { recursive: true, force: true }))
    const input = join(cwd, 'v8')
    const output = join(cwd, 'reports')
    await writeFile(
      join(cwd, 'example.mts'),
      [
        'function example(value: boolean) {',
        '  // An executed function does not make this line a hit.',
        '',
        '  if (value) {',
        '    return 1',
        '  }',
        '  return 0',
        '}',
        'example(false)',
      ].join('\n'),
    )
    // `node` by name: the converter reads V8 coverage, which only Node writes for NODE_V8_COVERAGE.
    execFileSync('node', ['example.mts'], {
      cwd,
      env: { ...process.env, NODE_V8_COVERAGE: input },
    })
    execFileSync(
      'node',
      [join(import.meta.dirname, 'native-coverage.mts'), input, output, '**/*.mts'],
      { cwd },
    )
    const lcov = await readFile(join(output, 'lcov.info'), 'utf8')
    expect(lcov).toContain('SF:example.mts')
    expect(lcov).toContain('DA:5,0')
    expect(lcov).toContain('DA:7,1')
    expect(lcov).not.toMatch(/^DA:[23],/m)
  })
})
