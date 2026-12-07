import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { request } from 'node:https'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  AWS_EMULATOR_IDLE_TIMEOUT_SECONDS,
  readAnnouncedPort,
  type RunningAwsEmulator,
} from '@vouchington/aws/testing'

// Forward-clock runs (.github/workflows/forward-clock.yml) preload libfaketime into the test
// process, which signs every request with the shifted clock. The package's `startAwsEmulator`
// spawns the binary with only PATH and HOME, so the emulator keeps the real clock and rejects each
// signature as RequestTimeTooSkewed (#7506). This starts the same binary with the shift forwarded,
// the way the clock-shifted PostgreSQL and Valkey containers run.

export type ForwardClockEnv = { ldPreload: string; faketime: string }

/** The libfaketime settings of a forward-clock run, or undefined for a regular run. */
export function forwardClockEnv(env: NodeJS.ProcessEnv = process.env): ForwardClockEnv | undefined {
  const { LD_PRELOAD: ldPreload, FAKETIME: faketime } = env
  if (!ldPreload?.includes('libfaketime') || !faketime) return undefined
  return { ldPreload, faketime }
}

export async function startForwardClockAwsEmulator(
  binary: string,
  shift: ForwardClockEnv,
  region = 'us-west-2',
): Promise<RunningAwsEmulator> {
  const home = await mkdtemp(join(tmpdir(), 'voucha-aws-emulator-'))
  const child = spawn(
    binary,
    [
      '--port',
      '0',
      '--telemetry',
      'off',
      '--idle-timeout',
      String(AWS_EMULATOR_IDLE_TIMEOUT_SECONDS),
    ],
    {
      env: {
        PATH: process.env.PATH,
        HOME: home,
        EMULATOR_TELEMETRY: 'off',
        LD_PRELOAD: shift.ldPreload,
        FAKETIME: shift.faketime,
        // Timers and timeouts keep their real duration, as in the test process.
        FAKETIME_DONT_FAKE_MONOTONIC: '1',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  )
  const stop = async () => {
    if (child.pid !== undefined && child.exitCode === null && child.signalCode === null) {
      const exited = once(child, 'exit')
      child.kill('SIGTERM')
      // A stuck emulator is killed outright after 5s.
      await once(child, 'exit', { signal: AbortSignal.timeout(5_000) }).catch(
        async (err: unknown) => {
          if (!(err instanceof Error) || err.name !== 'AbortError') throw err
          child.kill('SIGKILL')
          await exited
        },
      )
    }
    await rm(home, { recursive: true, force: true })
  }
  try {
    const port = await readAnnouncedPort(child)
    const stateDir = join(home, '.aws', 'emulator', String(port))
    const caPem = await readFile(join(stateDir, 'ca.pem'), 'utf8')
    const credentials = await readFile(join(stateDir, 'emulator_credentials'), 'utf8')
    const accessKeyId = /^\s*aws_access_key_id\s*=\s*(\S+)/m.exec(credentials)?.[1]
    const secretAccessKey = /^\s*aws_secret_access_key\s*=\s*(\S+)/m.exec(credentials)?.[1]
    if (!accessKeyId || !secretAccessKey) throw new Error('AWS Emulator wrote no credentials')
    const endpoint = `https://127.0.0.1:${port}`
    await checkHealth(endpoint, caPem)
    return { endpoint, region, caPem, accessKeyId, secretAccessKey, stop }
  } catch (err) {
    await stop()
    throw err
  }
}

async function checkHealth(endpoint: string, ca: string): Promise<void> {
  const status = await new Promise<number | undefined>((resolve, reject) => {
    const req = request(
      `${endpoint}/__admin/health`,
      { ca, signal: AbortSignal.timeout(60_000) },
      res => {
        res.resume()
        resolve(res.statusCode)
      },
    )
    req.once('error', reject)
    req.end()
  })
  if (status !== 200) throw new Error(`AWS Emulator at ${endpoint} answered health with ${status}`)
}
