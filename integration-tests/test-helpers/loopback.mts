import type { Server } from 'node:net'
import { listenOnFetchSafeLoopback } from '@vouchington/utils/fetch-ports'
import { runnerPortPolicy } from 'vouchington-tooling/runner-port-policy'

export function listenOnTestLoopback(server: Server): Promise<string> {
  return listenOnFetchSafeLoopback(server, {
    reservedRanges: [
      { first: runnerPortPolicy.reservedPortStart, last: runnerPortPolicy.reservedPortEnd },
    ],
  })
}
