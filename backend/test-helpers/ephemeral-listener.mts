import type { Server } from 'node:net'
import { listenOnFetchSafeEphemeralPort } from '@vouchington/utils/fetch-ports'

export type LoopbackHost = '::1' | '127.0.0.1'

// The platform helper always requests IPv4 loopback. Adapt only the bind host so
// IPv6 tests keep the same forbidden-port retries and listener cleanup.
export function listenOnHost(server: Server, host: string, maxBindAttempts?: number) {
  return listenOnFetchSafeEphemeralPort(
    {
      listen: port => server.listen(port, host),
      once: (event, listener) => server.once(event, listener),
      removeListener: (event, listener) => server.removeListener(event, listener),
      address: () => server.address(),
      close: callback => server.close(callback),
    },
    { maxBindAttempts },
  )
}

export async function listenOnLoopbackEphemeralPort(
  server: Server,
): Promise<{ host: LoopbackHost; port: number }> {
  try {
    return { host: '::1', port: await listenOnHost(server, '::1') }
  } catch (err) {
    if (!(err instanceof Error && 'code' in err && err.code === 'EAFNOSUPPORT')) throw err
    return { host: '127.0.0.1', port: await listenOnFetchSafeEphemeralPort(server) }
  }
}
