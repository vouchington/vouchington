import { runCommand, CommandFailedError } from '@vouchington/server-utils/child-process'
import { Writable } from 'node:stream'
import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { isDeployedEnvironment } from '@ts-shared/deploy-environment'

export type Probe = {
  type: string
  seconds: number
  audio: boolean
  width?: number
  height?: number
}

export async function probeMedia(path: string, type: string, maxSeconds: number) {
  const deployed = isDeployedEnvironment()
  const script = deployed
    ? '/app/probe/probe-child.mts'
    : fileURLToPath(new URL('./probe-child.mts', import.meta.url))
  const root = deployed
    ? '/app/probe'
    : fileURLToPath(new URL('../../', import.meta.resolve('mediainfo.js')))
  try {
    let output = ''
    const stdout = new Writable({
      write(chunk: Buffer, _encoding, callback) {
        if (output.length + chunk.length > 4096)
          return callback(new Error('Probe output exceeded limit'))
        output += chunk.toString('ascii')
        callback()
      },
    })
    await runCommand({
      command: deployed ? '/app/probe/node' : 'node',
      args: [
        '--permission',
        `--allow-fs-read=${dirname(script)}`,
        `--allow-fs-read=${root}`,
        `--allow-fs-read=${path}`,
        '--max-old-space-size=64',
        '--wasm-max-mem-pages=2048',
        script,
        path,
      ],
      env: deployed ? {} : { PATH: process.env.PATH },
      timeoutMs: 15000,
      stderrCapBytes: 4096,
      stdout,
    })
    const result: Probe = JSON.parse(output)
    if (result.type !== type || !Number.isFinite(result.seconds) || result.seconds <= 0)
      return 'invalid_tracks'
    if (result.seconds > maxSeconds) return 'too_long'
    if (
      type.startsWith('video/') &&
      ![result.width, result.height].every(
        n => Number.isSafeInteger(n) && Number(n) >= 32 && Number(n) <= 8192,
      )
    )
      return 'invalid_dimensions'
    return result
  } catch (err) {
    if (!(err instanceof CommandFailedError)) throw err
    return 'probe_failed'
  }
}
