import { spawnSync } from 'node:child_process'
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

const CAP_KIB = '12000000'
const plannerVersion = (
  JSON.parse(readFileSync('package.json', 'utf8')) as { devDependencies: Record<string, string> }
).devDependencies['no-mistakes']!.replace(/^[^0-9]*/, '')

// Aborts the Vitest plan after a partial write, as an allocation past the cap does, and records the
// limit it runs under.
const planner = `#!/usr/bin/env bash
for arg in "$@"; do
  case "$arg" in vitest | playwright) framework=$arg ;; esac
done
ulimit -v > "$RUNNER_TEMP/$framework.limit"
echo '{"partial":'
if [ "$framework" = vitest ]; then exit 134; fi
`

let temp: string

function writeExecutable(path: string, text: string) {
  writeFileSync(path, text)
  chmodSync(path, 0o755)
}

describe('test planner memory cap', () => {
  beforeEach(() => {
    temp = mkdtempSync(join(tmpdir(), 'test-plan-memory-cap-'))
    const bin = join(temp, `no-mistakes-${plannerVersion}`, 'node_modules', '.bin')
    mkdirSync(bin, { recursive: true })
    writeExecutable(join(bin, 'no-mistakes'), planner)
    const stubs = join(temp, 'stubs')
    mkdirSync(stubs)
    writeExecutable(join(stubs, 'gh'), "#!/usr/bin/env bash\nprintf 'ahead\\t1\\n'\n")
    writeExecutable(join(stubs, 'git'), '#!/usr/bin/env bash\n')
  })

  afterEach(() => {
    rmSync(temp, { recursive: true, force: true })
  })

  it.each(['test-plan-compute.sh', 'main-tests-compute-plans.sh'])(
    '%s caps each planner alone and drops a plan that aborts',
    script => {
      const result = spawnSync(
        'bash',
        [
          '--noprofile',
          '--norc',
          '-eo',
          'pipefail',
          '-c',
          `ulimit -v > "$RUNNER_TEMP/before.limit"
source .github/workflows/${script}
ulimit -v > "$RUNNER_TEMP/after.limit"`,
        ],
        {
          encoding: 'utf8',
          env: {
            PATH: `${join(temp, 'stubs')}:${process.env['PATH']}`,
            BASH_ENV: '/dev/null',
            RUNNER_TEMP: temp,
            PLANNER_VERSION: plannerVersion,
            CACHE_MATCHED_KEY: 'hit',
            VITEST_FULL: 'false',
            PLAYWRIGHT_FULL: 'false',
            BASE_SHA: 'a'.repeat(40),
            BEFORE_SHA: 'a'.repeat(40),
            GITHUB_SHA: 'b'.repeat(40),
            GITHUB_REPOSITORY: 'example/example',
            GH_TOKEN: 'unused',
          },
        },
      )
      const read = (file: string) => readFileSync(join(temp, file), 'utf8').trim()

      expect(result).toMatchObject({ status: 0 })
      expect(read('vitest.limit')).toBe(CAP_KIB)
      expect(read('playwright.limit')).toBe(CAP_KIB)
      expect(read('after.limit')).toBe(read('before.limit'))
      expect(existsSync(join(temp, 'plans', 'vitest.json'))).toBe(false)
      expect(read('plans/playwright.json')).toBe('{"partial":')
      expect(result.stdout).toContain('::warning::vitest test plan')
    },
  )
})
