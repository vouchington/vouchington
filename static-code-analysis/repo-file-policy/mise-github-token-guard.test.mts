import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { describe, expect, it } from 'vitest'

import { checkMiseGithubTokenGuard, miseTokenViolations } from './mise-github-token-guard.mts'

const workflow = (step: string, jobExtra = '') => `name: x
on: push
jobs:
  a:
    runs-on: ubuntu-latest
${jobExtra}    steps:
${step}
`

describe('mise github token guard', () => {
  it('passes a step that sets MISE_GITHUB_TOKEN', () => {
    const step = `      - run: ci/mise-install-with-retry.sh
        env:
          MISE_GITHUB_TOKEN: \${{ github.token }}`
    expect(miseTokenViolations(workflow(step))).toEqual([])
  })

  it('flags the retry script without a token, with its line', () => {
    expect(miseTokenViolations(workflow('      - run: ci/mise-install-with-retry.sh'))).toEqual([
      { line: 7 },
    ])
  })

  it('flags a bare mise install without a token', () => {
    const step = `      - run: |
          echo hi
          mise install aqua:x/y`
    expect(miseTokenViolations(workflow(step))).toHaveLength(1)
  })

  it('flags a token set only at job level', () => {
    const step = '      - run: ci/mise-install-with-retry.sh'
    const jobExtra = '    env:\n      MISE_GITHUB_TOKEN: ${{ github.token }}\n'
    expect(miseTokenViolations(workflow(step, jobExtra))).toHaveLength(1)
  })

  it('ignores comments, jdx/mise-action and unrelated steps', () => {
    const step = `      - uses: ./.github/actions/setup-mise
      - run: |
          # mise install is documented elsewhere
          echo done`
    expect(miseTokenViolations(workflow(step))).toEqual([])
  })

  it('checks composite action steps', () => {
    const action = `name: a
description: a
runs:
  using: composite
  steps:
    - shell: bash
      run: mise install
`
    expect(miseTokenViolations(action)).toEqual([{ line: 6 }])
  })

  it('flags mise install split across a backslash continuation', () => {
    const step = '      - run: |\n          mise \\\n            install'
    expect(miseTokenViolations(workflow(step))).toEqual([{ line: 7 }])
  })

  it('passes a step whose env is an alias of a map with the token', () => {
    const step = `      - run: echo first
        env: &tok
          MISE_GITHUB_TOKEN: \${{ github.token }}
      - run: mise install
        env: *tok`
    expect(miseTokenViolations(workflow(step))).toEqual([])
  })

  it('flags a step whose env is an alias of a map without the token', () => {
    const step = `      - run: echo first
        env: &other
          FOO: bar
      - run: mise install
        env: *other`
    expect(miseTokenViolations(workflow(step))).toEqual([{ line: 10 }])
  })

  it('flags an empty, null or whitespace-only token and passes a real one', () => {
    for (const token of ["''", '', "'  '", 'null']) {
      const step = `      - run: mise install\n        env:\n          MISE_GITHUB_TOKEN: ${token}`
      expect(miseTokenViolations(workflow(step))).toEqual([{ line: 7 }])
    }
    const ok = '      - run: mise install\n        env:\n          MISE_GITHUB_TOKEN: abc'
    expect(miseTokenViolations(workflow(ok))).toEqual([])
  })

  it('reports invalid YAML as an annotation and a valid neighbor as clean', async () => {
    const root = await mkdtemp(join(tmpdir(), 'voucha-mise-guard-'))
    try {
      await mkdir(join(root, '.github/workflows'), { recursive: true })
      await writeFile(join(root, '.github/workflows/broken.yml'), 'jobs: [unclosed\n')
      await writeFile(
        join(root, '.github/workflows/ok.yml'),
        workflow('      - run: mise install\n        env:\n          MISE_GITHUB_TOKEN: abc'),
      )
      const errors: string[] = []
      checkMiseGithubTokenGuard(
        root,
        ['.github/workflows/broken.yml', '.github/workflows/ok.yml'],
        errors,
      )
      expect(errors).toEqual([
        '::error file=.github/workflows/broken.yml::.github/workflows/broken.yml: invalid YAML ' +
          '(Flow sequence in block collection must be sufficiently indented and end with a ] at ' +
          'line 2, column 1:\n\njobs: [unclosed\n\n^\n)',
      ])
    } finally {
      await rm(root, { force: true, recursive: true })
    }
  })

  it('reports annotations for tracked workflow and action files only', async () => {
    const root = await mkdtemp(join(tmpdir(), 'voucha-mise-guard-'))
    try {
      const files = {
        '.github/workflows/bad.yml': workflow('      - run: mise install'),
        '.github/actions/x/action.yml':
          'runs:\n  using: composite\n  steps:\n    - run: mise install\n',
        'docs/other.yml': workflow('      - run: mise install'),
      }
      for (const [file, content] of Object.entries(files)) {
        await mkdir(dirname(join(root, file)), { recursive: true })
        await writeFile(join(root, file), content)
      }
      const errors: string[] = []
      checkMiseGithubTokenGuard(root, Object.keys(files), errors)
      const message = (file: string, line: number) =>
        `::error file=${file},line=${line}::${file}:${line}: step runs mise install without ` +
        'MISE_GITHUB_TOKEN; set it to ${{ github.token }} at step level (anonymous GitHub API ' +
        'calls hit the 60/hour limit, #7001)'
      expect(errors).toEqual([
        message('.github/workflows/bad.yml', 7),
        message('.github/actions/x/action.yml', 4),
      ])
    } finally {
      await rm(root, { force: true, recursive: true })
    }
  })
})
