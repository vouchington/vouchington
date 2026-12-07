import { execFile } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { describe, expect, it } from 'vitest'

import { sourceBashArgs } from '../test-helpers/initialize.mts'

const execFileAsync = promisify(execFile)
const schemaDriftDetectorsPath = fileURLToPath(
  new URL('../lib/schema-drift-detectors.sh', import.meta.url),
)

describe('initialize schema drift detector structure', () => {
  it('loads migration-specific schema drift detectors from dev/lib', async () => {
    const { stdout } = await execFileAsync(
      'bash',
      sourceBashArgs(schemaDriftDetectorsPath, 'declare -F'),
    )

    expect(stdout).toContain('declare -f detect_recently_viewed_schema_drift')
    expect(stdout).toContain('declare -f detect_community_auto_tagger_schema_drift')
    expect(stdout).toContain('declare -f detect_posts_language_schema_drift')
    expect(stdout).toContain('declare -f detect_stale_schema_reason')
  })
})
