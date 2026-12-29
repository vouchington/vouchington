import { fork, execFileSync } from 'node:child_process'
import { once } from 'node:events'
import { existsSync, readFileSync, readlinkSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import {
  assertLocal,
  isOwnerCommand,
  connectionFile,
  runtimeDir,
  containerPrefix,
} from './local-s3.mts'

const failureFile = join(runtimeDir, 's3.failed')
const pidFile = join(runtimeDir, 's3.pid')
const owner = join(import.meta.dirname, 'local-s3-owner.mts')
function running() {
  if (!existsSync(pidFile)) return false
  const pid = Number(readFileSync(pidFile, 'utf8'))
  try {
    if (!Number.isSafeInteger(pid) || pid <= 0) return false
    // Linux comm is the main thread's name (node-MainThread), not the executable.
    if (process.platform === 'linux') {
      const executable = readlinkSync(`/proc/${pid}/exe`)
      const argv = readFileSync(`/proc/${pid}/cmdline`, 'utf8')
      return isOwnerCommand(executable, argv, owner)
    }
    const field = (name: string) =>
      execFileSync('ps', ['-ww', '-p', String(pid), '-o', name], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
      }).trim()
    return isOwnerCommand(field('comm='), field('command='), owner)
  } catch {
    return false
  }
}

async function waitFor(check: () => boolean, timeout: number) {
  const deadline = Date.now() + timeout
  while (!check()) {
    if (Date.now() >= deadline) throw new Error('Local S3 timed out. Check the aws-emulator tab.')
    // oxlint-disable-next-line no-await-in-loop -- observe the owner between readiness probes.
    await delay(150)
  }
}

function port() {
  const data = JSON.parse(readFileSync(connectionFile, 'utf8')) as { port: number }
  if (!Number.isInteger(data.port)) throw new Error('Invalid S3 relay port')
  return data.port
}

switch (process.argv[2]) {
  case 'start': {
    rmSync(failureFile, { force: true })
    try {
      assertLocal(process.env)
      if (running()) throw new Error('Local S3 already running')
      rmSync(connectionFile, { force: true })
      rmSync(join(runtimeDir, 's3.stop'), { force: true })
      // The child also cleans up on IPC disconnect if the terminal dies abruptly.
      const child = fork(owner, [], {
        execArgv: [],
        detached: true,
        stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
        env: {
          PATH: process.env.PATH,
          HOME: process.env.HOME,
          TMPDIR: process.env.TMPDIR,
          DOCKER_HOST: process.env.DOCKER_HOST,
          HTTPS_PROXY: process.env.HTTPS_PROXY,
        },
      })
      for (const event of ['SIGTERM', 'SIGINT', 'SIGHUP'] as const)
        process.once(event, () => child.kill())
      let phase = 'launching the owner'
      child.on('message', message => {
        if (typeof message === 'string') phase = message
      })
      writeFileSync(pidFile, String(child.pid))
      try {
        const [code, signal] = await once(child, 'exit')
        if (code !== 0 || phase !== 'serving local S3')
          throw new Error(
            `Local S3 failed while ${phase} (${signal ?? `exit ${code}`}). Check the aws-emulator tab.`,
          )
      } finally {
        if (!existsSync(connectionFile)) rmSync(pidFile, { force: true })
      }
    } catch (err) {
      writeFileSync(failureFile, err instanceof Error ? err.message : 'Local S3 failed to start', {
        mode: 0o600,
      })
      throw err
    }
    break
  }
  case 'stop':
    rmSync(failureFile, { force: true })
    if (running()) {
      // Signal via a file rather than killing a potentially reused pid.
      writeFileSync(join(runtimeDir, 's3.stop'), '')
      await waitFor(() => !running(), 30000)
    }
    // A terminal can kill its entire process tree before the owner's finally runs.
    // Scope recovery to the dev prefix for this physical checkout, never test runs.
    if (process.platform === 'darwin' && existsSync(pidFile)) {
      const names = execFileSync(
        'docker',
        ['ps', '--filter', `name=^/${containerPrefix}-[0-9]+-[0-9]+$`, '--format', '{{.Names}}'],
        { encoding: 'utf8' },
      ).trim()
      if (names) execFileSync('docker', ['stop', ...names.split('\n')])
    }
    rmSync(connectionFile, { force: true })
    rmSync(pidFile, { force: true })
    rmSync(join(runtimeDir, 's3.stop'), { force: true })
    break
  case 'wait':
    await waitFor(() => {
      if (existsSync(failureFile)) throw new Error(readFileSync(failureFile, 'utf8'))
      return running() && existsSync(connectionFile)
    }, 300000)
    break
  case 'port':
    console.log(port())
    break
}
