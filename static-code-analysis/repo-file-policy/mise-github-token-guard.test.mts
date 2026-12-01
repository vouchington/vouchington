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
      expect(errors).toHaveLength(2)
      expect(errors[0]).toContain('::error file=.github/workflows/bad.yml,line=7::')
      expect(errors[0]).toContain('MISE_GITHUB_TOKEN')
    } finally {
      await rm(root, { force: true, recursive: true })
    }
  })
})
