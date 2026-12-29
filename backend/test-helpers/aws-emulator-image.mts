import { execFile } from 'node:child_process'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'

const run = promisify(execFile)

async function docker(args: string[], signal: AbortSignal, env = process.env) {
  signal.throwIfAborted()
  const { stdout } = await run('docker', args, { env, signal, killSignal: 'SIGKILL' })
  return stdout.trim()
}

export async function ensureAwsEmulatorImage(
  image: string,
  cancel?: AbortSignal,
  command = docker,
) {
  const deadline = AbortSignal.timeout(90_000)
  const signal = cancel ? AbortSignal.any([cancel, deadline]) : deadline
  try {
    await command(['image', 'inspect', '--format', '{{.Id}}', image], signal)
    return
  } catch (err) {
    if (!(err instanceof Error && err.message.includes('No such image'))) throw err
  }

  try {
    const host =
      process.env.DOCKER_HOST ||
      (await command(['context', 'inspect', '--format', '{{.Endpoints.docker.Host}}'], signal))
    if (!host) throw new Error('Docker context has no endpoint')
    const config = await mkdtemp(join(tmpdir(), 'voucha-emulator-'))
    try {
      // An empty directory lets Docker auto-detect the macOS keychain helper.
      await writeFile(join(config, 'config.json'), JSON.stringify({ auths: { 'ghcr.io': {} } }))
      await command(['pull', image], signal, {
        ...process.env,
        DOCKER_CONFIG: config,
        DOCKER_CONTEXT: '',
        DOCKER_HOST: host,
      })
    } finally {
      await rm(config, { recursive: true, force: true })
    }
  } catch (err) {
    throw new Error(`Failed to pull AWS Emulator image ${image} anonymously`, {
      cause: err,
    })
  }
}
