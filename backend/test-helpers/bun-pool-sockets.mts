import { readlinkSync } from 'node:fs'
import { Socket } from 'node:net'
import type { EventEmitter } from 'node:events'
import { readBunForkResources } from '../../test-helpers/bun-test/fork-leak.mts'

// Bun does not emit TCPWRAP async hooks. Keep one identity per live TCP inode
// even if pg only recognizes the connection on a later handshake turn.
type Identity = { inode: string }
type Registry = {
  pools: WeakSet<EventEmitter>
  streams: Map<Socket, string>
  active: Map<string, Identity>
}
const key = Symbol.for('bun-fork-leak-pool-sockets')
const host = globalThis as typeof globalThis & { [key]?: Registry }
host[key] ??= {
  pools: new WeakSet<EventEmitter>(),
  streams: new Map<Socket, string>(),
  active: new Map<string, Identity>(),
}
const registry = host[key]

export function bunSocketInode(stream: import('node:stream').Duplex): string | undefined {
  if (stream.destroyed) return
  const fd: unknown = Reflect.get(stream, '_handle')?.fd
  if (typeof fd !== 'number' || !Number.isInteger(fd) || fd < 0) return
  try {
    const target = readlinkSync(`/proc/self/fd/${fd}`)
    if (target.startsWith('socket:[')) return target.slice(8, -1)
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err
  }
  return undefined
}

function track(client: unknown) {
  if (typeof client !== 'object' || !client) return
  const stream: unknown = Reflect.get(client, 'connection')?.stream
  if (!(stream instanceof Socket) || stream.connecting || registry.streams.has(stream)) return
  const inode = bunSocketInode(stream)
  if (!inode) return
  registry.streams.set(stream, inode)
  stream.once('close', () => registry.streams.delete(stream))
}

export function registerBunPoolSockets(pools: EventEmitter[]) {
  for (const pool of pools) {
    if (registry.pools.has(pool)) continue
    registry.pools.add(pool)
    pool.on('connect', track)
    // After a module reset, some clients can predate the first registration.
    const clients: unknown = Reflect.get(pool, '_clients')
    if (Array.isArray(clients)) {
      for (const client of clients) track(client)
    }
  }
}

export function readBunPoolSocketHandles() {
  const inodes = new Set<string>()
  readBunForkResources(inodes)
  const active = new Map<string, Identity>()
  for (const inode of inodes) active.set(inode, registry.active.get(inode) ?? { inode })
  registry.active = active
  const owned = new Set<Identity>()
  for (const [stream, inode] of registry.streams) {
    if (stream.destroyed) {
      registry.streams.delete(stream)
      continue
    }
    // An fd can be reused between close and the close callback.
    const identity = active.get(inode)
    if (identity && bunSocketInode(stream) === inode) owned.add(identity)
  }
  return { active: new Set(active.values()), owned }
}

// pg-pool removes an idle client before its socket finishes closing. Give
// already-ended writes two more close turns, never wait for an idle timeout.
// The next procfs scan still counts every socket that remains open.
export async function settleBunPoolCloses(waitForTurn: () => Promise<void>) {
  for (let turn = 0; turn < 2; turn++) {
    if (![...registry.streams.keys()].some(stream => stream.writableEnded && !stream.destroyed))
      return
    await waitForTurn()
  }
}
