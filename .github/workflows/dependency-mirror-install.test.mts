import { execFile } from 'node:child_process'
import { access, constants, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { promisify } from 'node:util'
import { describe, expect, it } from 'vitest'

const exec = promisify(execFile)

describe('dependency mirror installer', () => {
  // The fake curl replays CURL_STATUSES (the last repeats) and writes a corrupt body on a 2xx.
  it.each([
    {
      name: 'a corrupt download',
      statuses: '200',
      exit: 0,
      calls: 2,
      stderrPattern:
        'checksum mismatch on every attempt: expected 3737fbbd\\w+, got [0-9a-f]{64} [0-9a-f]{64}',
    },
    { name: 'a transport failure', statuses: '000', exit: 42, calls: 2, stderrPattern: '' },
    { name: 'a 503', statuses: '503', exit: 0, calls: 2, stderrPattern: '' },
    { name: 'a 404', statuses: '404', exit: 0, calls: 1, stderrPattern: '' },
  ])(
    'rejects an unverified regctl download after $name',
    async ({ statuses, exit, calls, stderrPattern }) => {
      const directory = await mkdtemp(join(tmpdir(), 'dependency-mirror-install-'))
      try {
        await writeFile(
          join(directory, 'curl'),
          `#!/bin/bash
echo call >> "$CURL_LOG"
n=$(wc -l < "$CURL_LOG")
read -r -a statuses <<< "$CURL_STATUSES"
idx=$((n - 1)); if [ "$idx" -ge "\${#statuses[@]}" ]; then idx=$((\${#statuses[@]} - 1)); fi
status="\${statuses[$idx]}"
while [ "$#" -gt 0 ]; do
  if [ "$1" = --output ]; then
    case "$status" in 2*) printf 'corrupted download' > "$2";; esac
  fi
  shift
done
printf '%s' "$status"
exit "$CURL_EXIT"
`,
          { mode: 0o755 },
        )
        const target = join(directory, 'regctl')
        const curlLog = join(directory, 'curl.log')
        await writeFile(curlLog, '')
        const result = await exec(
          'bash',
          ['-e', resolve('.github/workflows/dependency-mirror-install-regctl.sh')],
          {
            env: {
              ...process.env,
              PATH: `${directory}:${process.env.PATH}`,
              REGCTL_PATH: target,
              CURL_EXIT: String(exit),
              CURL_LOG: curlLog,
              CURL_STATUSES: statuses,
              CI_DOWNLOAD_BACKOFF_SECONDS: '0',
            },
          },
        )
          .then(() => ({ code: 0, stderr: '' }))
          .catch((err: unknown) => err as Error & { code: number; stderr: string })

        expect(result.code).toBe(1)
        expect((await readFile(curlLog, 'utf8')).split('\n').filter(Boolean)).toHaveLength(calls)
        expect(result.stderr).toMatch(new RegExp(stderrPattern))
        await expect(access(target, constants.X_OK)).rejects.toMatchObject({ code: 'ENOENT' })
      } finally {
        await rm(directory, { recursive: true, force: true })
      }
    },
  )
})
