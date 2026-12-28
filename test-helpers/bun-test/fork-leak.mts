import { appendFileSync, readdirSync, readFileSync, readlinkSync } from 'node:fs'
import { isAbsolute, join } from 'node:path'
import { createForkLeakDetector } from '@vouchington/vitest/diagnostics'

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
export function readBunForkResources(): string[] {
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

// --isolate keeps the PID but discards the global detector between files.
// Replay only completed checkpoints, never intermediate pool handshake samples.
// The coordinator owns a fresh private directory per run and removes it on exit.
export function createBunForkLeakDetector() {
  const directory = process.env.BUN_TEST_FORK_LEAK_DIR
  if (!directory || !isAbsolute(directory)) {
    throw new Error('Bun fork leak checks require an absolute BUN_TEST_FORK_LEAK_DIR for this run')
  }
  const file = join(directory, `${process.pid}.jsonl`)
  const detector = createForkLeakDetector()
  const history = readFileSync(file, { encoding: 'utf8', flag: 'a+' })
  for (const entry of history.split('\n')) {
    if (!entry) continue
    const [source, counts] = JSON.parse(entry) as [string, [string, number][]]
    detector.record(new Map(counts), source)
  }
  return {
    record(counts: ReadonlyMap<string, number>, source: string) {
      appendFileSync(file, `${JSON.stringify([source, [...counts]])}\n`)
      return detector.record(counts, source)
    },
  }
}
