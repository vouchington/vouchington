import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { ensureAwsEmulatorImage } from './aws-emulator-image.mts'

describe('AWS Emulator runtime image', () => {
  const image = 'ghcr.io/example/runtime:public'

  it('uses the cached image without a registry request', async () => {
    const docker = vi.fn<(args: string[]) => Promise<string>>().mockResolvedValue('cached')
    await ensureAwsEmulatorImage(image, undefined, docker)
    expect(docker.mock.calls.map(([args]) => args)).toEqual([
      ['image', 'inspect', '--format', '{{.Id}}', image],
    ])
  })

  it.each([false, true])(
    'pulls a missing image with disposable anonymous auth (failure: %s)',
    async fail => {
      const host = 'unix:///example.sock'
      vi.stubEnv('DOCKER_HOST', fail ? host : undefined)
      const failure = new Error('registry unavailable')
      let config = ''
      const calls: string[][] = []
      try {
        const result = ensureAwsEmulatorImage(image, undefined, async (args, _signal, env) => {
          calls.push(args)
          if (args[0] === 'image') throw new Error('No such image')
          if (args[0] === 'context') return host
          expect(env?.DOCKER_HOST).toBe(host)
          expect(env?.DOCKER_CONTEXT).toBe('')
          config = env?.DOCKER_CONFIG ?? ''
          expect(config).toBeTruthy()
          expect(JSON.parse(await readFile(join(config, 'config.json'), 'utf8'))).toEqual({
            auths: { 'ghcr.io': {} },
          })
          if (fail) throw failure
          return ''
        })
        const outcome = await result.catch((err: unknown) => err)
        const pullError = expect.objectContaining({
          message: expect.stringContaining(image),
          cause: failure,
        })
        expect(outcome).toEqual(fail ? pullError : undefined)
        expect(calls.slice(1)).toEqual([
          ...(fail ? [] : [['context', 'inspect', '--format', '{{.Endpoints.docker.Host}}']]),
          ['pull', image],
        ])
        expect(config).toBeTruthy()
        expect(existsSync(config)).toBe(false)
      } finally {
        vi.unstubAllEnvs()
      }
    },
  )
})
