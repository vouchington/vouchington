// Selected only by the local launcher. Keep the binding out of the deployed Env.
import { isDeployedWorkerEnvironment } from './production-mode.mts'
import worker from './index.mts'
import type { Env, EdgeExecutionContext } from './types.mts'
export { CachedOrigin } from './index.mts'

export default {
  async fetch(
    request: Request,
    env: Env & { LOCAL_S3_PORT?: string },
    context: EdgeExecutionContext,
  ) {
    const url = new URL(request.url)
    const prefix = '/__local/s3'
    if (!url.pathname.startsWith(`${prefix}/`)) return worker.fetch(request, env, context)
    const port = env.LOCAL_S3_PORT
    if (
      !port ||
      !/^[1-9]\d{0,4}$/u.test(port) ||
      url.hostname !== 'localhost' ||
      isDeployedWorkerEnvironment(env)
    ) {
      return new Response('Not Found', { status: 404 })
    }
    const headers = new Headers()
    for (const name of ['content-type', 'content-length']) {
      const value = request.headers.get(name)
      if (value) headers.set(name, value)
    }
    return fetch(`http://127.0.0.1:${port}${url.pathname.slice(prefix.length)}${url.search}`, {
      method: request.method,
      headers,
      body: request.body,
      redirect: 'manual',
    })
  },
}
