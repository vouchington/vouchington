import { workerQueuePrefix } from '@data-stores/valkey-core/glide-mq-client'
import onError from '@modules/on-error'
import { registerWorkerQueueScriptFile } from './glide-mq-scripts.mts'
import { workerQueueCommandClient } from './glide-mq-shared-client.mts'

const wakeScript = registerWorkerQueueScriptFile('wake-idle-ordering-group.lua', import.meta.url)

export async function wakeIdleOrderingGroup(
  queue: string,
  group: string,
  prefix = workerQueuePrefix,
) {
  const base = `${prefix ?? 'glide'}:{${queue}}`
  return workerQueueCommandClient.invokeScript(wakeScript, {
    keys: [`${base}:group:${group}`, `${base}:groupq:${group}`, `${base}:ratelimited`],
    args: [group],
  })
}

export function watchIdleOrderingGroup(queue: string, group: string, prefix?: string) {
  let closed = false
  let timer: NodeJS.Timeout | undefined
  let pending: Promise<void>
  async function check() {
    try {
      await wakeIdleOrderingGroup(queue, group, prefix)
    } catch (err) {
      onError(err instanceof Error ? err : new Error(String(err)))
    }
    if (!closed)
      timer = setTimeout(() => {
        pending = check()
      }, 30_000).unref()
  }
  pending = check()
  return async () => {
    closed = true
    clearTimeout(timer)
    await pending
  }
}
