import { EventEmitter, once } from 'node:events'
import { connect, createServer, type Socket } from 'node:net'
import { describe, expect, it } from 'vitest'
import { waitForResourceCloseCallbacks } from '@vouchington/vitest/diagnostics'
import {
  registerBunPoolSockets,
  readBunPoolSocketHandles,
  settleBunPoolCloses,
} from '../backend/test-helpers/bun-pool-sockets.mts'

describe('Bun PostgreSQL close settlement', () => {
  it('bounds the wait and keeps a half-open socket visible', async () => {
    const expected =
      process.platform === 'linux'
        ? { idle: 0, halfOpen: 2, retained: 1, turns: 3, remaining: 0 }
        : { message: 'Bun fork leak checks require Linux procfs' }
    expect(await observeClose().catch((err: unknown) => err)).toMatchObject(expected)
  })
})

async function observeClose() {
  const pool = new EventEmitter()
  registerBunPoolSockets([pool])
  const server = createServer({ allowHalfOpen: true })
  const sockets: Socket[] = []
  try {
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    const address = server.address()
    if (!address || typeof address === 'string') throw new Error('TCP server has no address')
    const accepted = once(server, 'connection')
    const client = connect(address.port, '127.0.0.1')
    sockets.push(client)
    await once(client, 'connect')
    const [peer] = await accepted
    sockets.push(peer)
    pool.emit('connect', { connection: { stream: client } })
    let turns = 0
    const wait = async () => {
      turns++
      await waitForResourceCloseCallbacks()
    }
    await settleBunPoolCloses(wait)
    const idle = turns
    client.end()
    await settleBunPoolCloses(wait)
    const halfOpen = turns
    const retained = readBunPoolSocketHandles().owned.size
    await settleBunPoolCloses(async () => {
      turns++
      const closed = once(client, 'close')
      peer.end()
      await closed
    })
    return { idle, halfOpen, retained, turns, remaining: readBunPoolSocketHandles().owned.size }
  } finally {
    for (const socket of sockets) socket.destroy()
    server.close()
  }
}
