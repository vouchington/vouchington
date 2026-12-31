import { readdirSync, readFileSync, readlinkSync } from 'node:fs'
import { performance } from 'node:perf_hooks'
import type { PoolMetrics } from '@vouchington/vitest/diagnostics'

type Handles = { active: ReadonlySet<object>; owned: ReadonlySet<object> }

// Distinguish an established socket becoming pool-owned from a new connection.
// Apply the same comparison in reverse for departures and lost ownership.
function arrivals(before: Handles, after: Handles) {
  let registered = 0
  let other = 0
  let reclassified = 0
  for (const socket of after.active) {
    if (before.active.has(socket)) {
      if (after.owned.has(socket) && !before.owned.has(socket)) reclassified++
    } else if (after.owned.has(socket)) registered++
    else other++
  }
  return { registered, other, reclassified }
}

function describeChanges(before: Handles, after: Handles, elapsed: number) {
  const added = arrivals(before, after)
  const removed = arrivals(after, before)
  return `${Math.round(elapsed)}ms pg +${added.registered}/-${removed.registered} other +${added.other}/-${removed.other} reclassified +${added.reclassified}/-${removed.reclassified}`
}

function detectorCounts(tcpSockets: number, pools: PoolMetrics | null) {
  if (!pools) return `${tcpSockets}/unknown`
  let idle = 0
  let busy = 0
  let waiting = 0
  for (const pool of Object.values(pools)) {
    idle += pool.idle
    busy += pool.nonIdleOrConnecting
    waiting += pool.waiting
  }
  return `${tcpSockets}/${idle}/${busy}/${waiting}`
}

// Compare the last sample of each test, retaining identities for just one
// interval. The detector can use an earlier sample during a handshake.
export function trackBunSocketOwnership(read: () => Handles | null) {
  const recent: { counts: string; changes: string; detector: string }[] = []
  let previous: Handles | null = null
  let previousTime = 0
  let latest: Handles | null = null
  return {
    sample() {
      latest = read()
      return latest
    },
    checkpoint(tcpSockets: number, pools: PoolMetrics | null) {
      if (recent.length === 8) recent.shift()
      const now = performance.now()
      recent.push({
        detector: detectorCounts(tcpSockets, pools),
        counts: latest ? `${latest.owned.size}/${latest.active.size}` : 'unknown',
        changes: latest && previous ? describeChanges(previous, latest, now - previousTime) : 'n/a',
      })
      previous = latest
      previousTime = now
      latest = null
    },
    describe() {
      return [
        `Bun last samples (registered PostgreSQL/active TCP, oldest first): ${recent.map(row => row.counts).join(' -> ')}`,
        `Bun detector checkpoints (TCP/PG idle/non-idle or connecting/waiting, oldest first): ${recent.map(row => row.detector).join(', ')}`,
        `Bun TCP changes since prior checkpoint (reclassified +into/-out of pg): ${recent.map(row => row.changes).join(' | ')}`,
      ].join('\n')
    },
  }
}

function socketInodes(): Set<string> {
  const sockets = new Set<string>()
  for (const fd of readdirSync('/proc/self/fd')) {
    try {
      const target = readlinkSync(`/proc/self/fd/${fd}`)
      if (target.startsWith('socket:[')) sockets.add(target.slice(8, -1))
    } catch (err) {
      // A descriptor, including readdir's own, may close before readlink.
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err
    }
  }
  return sockets
}

function socketRows(table: 'tcp' | 'tcp6' | 'unix'): string[] {
  let contents: string
  try {
    contents = readFileSync(`/proc/self/net/${table}`, 'utf8')
  } catch (err) {
    // A kernel without IPv6 exposes only the IPv4 table.
    if (table === 'tcp6' && (err as NodeJS.ErrnoException).code === 'ENOENT') return []
    throw err
  }
  const [header, ...rows] = contents.trim().split('\n')
  if (!header?.toLowerCase().includes('inode'))
    throw new Error(`Unsupported Linux ${table} socket table`)
  return rows
}

// Check open descriptors every time. Cache only stable classifications, including
// Unix IPC sockets (null), so a worker channel cannot force a full scan per test.
type SocketType = 'TCPSocketWrap' | 'TCPServerWrap' | null
let stableSockets = new Map<string, SocketType>()

// Bun 1.5 omits live TCP handles from getActiveResourcesInfo(). Linux socket
// tables cover the network namespace, so count only this worker's open inodes.
export function readBunForkResources(tcpSockets?: Set<string>): string[] {
  if (process.platform !== 'linux') throw new Error('Bun fork leak checks require Linux procfs')
  const resources = process
    .getActiveResourcesInfo()
    .filter(type => type !== 'TCPServerWrap' && type !== 'TCPSocketWrap' && type !== 'ConnectWrap')
  const sockets = socketInodes()
  const stable = new Map<string, SocketType>()
  for (const inode of sockets) {
    const previous = stableSockets.get(inode)
    if (previous === undefined) continue
    if (previous) resources.push(previous)
    if (previous === 'TCPSocketWrap') tcpSockets?.add(inode)
    stable.set(inode, previous)
    sockets.delete(inode)
  }
  stableSockets = stable
  if (!sockets.size) return resources
  for (const table of ['tcp', 'tcp6'] as const) {
    for (const row of socketRows(table)) {
      // Linux proc_net_tcp(5) combines tx/rx and timer fields in each data row.
      const fields = row.trim().split(/\s+/)
      const state = fields[3]
      const inode = fields[9]
      if (!inode || !state) throw new Error(`Malformed Linux ${table} socket row`)
      if (!sockets.delete(inode)) continue
      const type = state === '0A' ? 'TCPServerWrap' : 'TCPSocketWrap'
      if (state === '0A' || state === '01') stable.set(inode, type)
      resources.push(type)
      if (type === 'TCPSocketWrap') tcpSockets?.add(inode)
      if (state === '02') resources.push('ConnectWrap')
    }
  }
  if (sockets.size) {
    for (const row of socketRows('unix')) {
      const inode = row.trim().split(/\s+/, 7)[6]
      if (inode && sockets.has(inode)) stable.set(inode, null)
    }
  }
  return resources
}
