import { execFile } from 'node:child_process'

import { dirname } from 'node:path'

import { promisify } from 'node:util'

import { initializeBashArgs } from './initialize.mts'

const execFileAsync = promisify(execFile)

export async function runHelper({
  cwd,
  script,
  home,
}: {
  cwd: string
  script: string
  home?: string
}) {
  const result = await execFileAsync('bash', initializeBashArgs(script), {
    cwd,
    env: {
      ...process.env,
      HOME: home ?? dirname(cwd),
    },
  })

  return result.stdout.trim()
}
