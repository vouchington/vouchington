import { execFileSync, spawnSync } from 'node:child_process'
import { closeSync, mkdtempSync, openSync, rmSync, writeSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

const SCRIPT = '.github/workflows/explain-analyze-background.sh'

let runnerTemp = ''

function run(...args: string[]) {
  return spawnSync('bash', [SCRIPT, ...args], {
    env: { ...process.env, RUNNER_TEMP: runnerTemp },
    encoding: 'utf8',
    timeout: 3000,
  })
}

describe('explain-analyze background steps', () => {
  beforeEach(() => {
    runnerTemp = mkdtempSync(join(tmpdir(), 'explain-background-'))
  })
  afterEach(() => {
    rmSync(runnerTemp, { recursive: true, force: true })
  })

  it('returns from begin at once and lets finish wait for the command and print its output', () => {
    const begin = run('begin', 'slow', 'bash', '-c', 'sleep 1; echo finished-after-begin')
    expect(begin.status).toBe(0)
    expect(begin.stdout).not.toContain('finished-after-begin')
    const finish = run('finish', 'slow')
    expect({ status: finish.status, stdout: finish.stdout }).toEqual({
      status: 0,
      stdout: 'finished-after-begin\n',
    })
  })

  it('prints the partial log while the command is still blocked', async () => {
    const gate = join(runnerTemp, 'release')
    const ready = join(runnerTemp, 'ready')
    execFileSync('mkfifo', [gate, ready])
    const readyFd = openSync(ready, 'r+')
    const fd = openSync(gate, 'r+')
    try {
      const begin = run(
        'begin',
        'postgres',
        'bash',
        '-c',
        'echo unpacking; cat "$RUNNER_TEMP/explain-background/postgres.log" > "$RUNNER_TEMP/ready"; read -r _ < "$RUNNER_TEMP/release"',
      )
      expect(begin.status).toBe(0)
      const line = execFileSync('head', ['-n', '1'], {
        stdio: [readyFd, 'pipe', 'pipe'],
        encoding: 'utf8',
        timeout: 2000,
      })
      expect(line).toBe('unpacking\n')
      const partial = run('log', 'postgres')
      expect(partial.status).toBe(0)
      expect(partial.stdout).toContain('still running')
      expect(partial.stdout).toContain('unpacking\n')
    } finally {
      writeSync(fd, 'release\n')
      const finish = run('finish', 'postgres')
      closeSync(readyFd)
      closeSync(fd)
      expect(finish.status).toBe(0)
    }
  })

  it('reports the exit status without repeating a finished log', () => {
    run('begin', 'done', 'bash', '-c', 'echo reason; exit 3')
    expect(run('finish', 'done').stdout).toContain('reason')
    const log = run('log', 'done')
    expect(log.status).toBe(0)
    expect(log.stdout).toBe('Background command done finished with status 3\n')
  })

  it('fails finish when the command failed and still prints what it wrote', () => {
    run('begin', 'broken', 'bash', '-c', 'echo reason; exit 3')
    const finish = run('finish', 'broken')
    expect(finish.status).toBe(1)
    expect(finish.stdout).toContain('reason')
    expect(finish.stdout).toContain('Background command broken failed')
  })

  it('fails finish for a command that was never started', () => {
    const finish = run('finish', 'missing')
    expect(finish.status).toBe(1)
    expect(finish.stdout).toContain('Background command missing was never started')
  })

  it('rejects a call without a name', () => {
    expect(run('begin').status).toBe(2)
  })
})
