import { GlideClient } from '@valkey/valkey-glide'

/**
 * CI's private cache is a job service that the runner creates before the tests, so no test calls
 * Docker. One file owns it at a time and starts from an empty server with zeroed command counts.
 * The run did not create the server, so closing a file's cache leaves it running.
 */
export function jobPlatformStatsCache(url: string) {
  return async () => {
    const { hostname, port } = new URL(url)
    const client = await GlideClient.createClient({
      addresses: [{ host: hostname, port: Number(port) }],
    })
    try {
      await client.flushall()
      await client.scriptFlush()
      await client.configResetStat()
    } finally {
      client.close()
    }
    return { url, close() {} }
  }
}
