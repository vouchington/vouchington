import { Agent } from 'node:http'
import type { Duplex } from 'node:stream'

// Each AWS client keeps its own connections for reuse, so their number follows how many clients a
// process has used and is not a leak. The fork leak check leaves out the ones that are idle.
type Registry = { ports: Set<number>; agents: Set<Agent> }
const key = Symbol.for('aws-emulator-idle-sockets')
const host = globalThis as typeof globalThis & { [key]?: Registry }

/** Follows every HTTP agent from the first time it keeps a connection for reuse. */
export function trackAwsEmulatorAgents(endpoint: string) {
  const port = Number(new URL(endpoint).port)
  if (!port) throw new Error('AWS Emulator endpoint has no port')
  if (host[key]) {
    host[key].ports.add(port)
    return
  }
  const registry: Registry = { ports: new Set([port]), agents: new Set() }
  host[key] = registry
  // https.Agent inherits this method. An agent calls it just before it lists a socket as free.
  const keepSocketAlive = Agent.prototype.keepSocketAlive
  Agent.prototype.keepSocketAlive = function (this: Agent, socket) {
    registry.agents.add(this)
    return keepSocketAlive.call(this, socket)
  }
}

/** Emulator connections an agent lists as free. One with a request or an unread response is absent. */
export function idleAwsEmulatorSockets(): Duplex[] {
  const registry = host[key]
  if (!registry) return []
  const idle: Duplex[] = []
  for (const agent of registry.agents) {
    const free = Object.values(agent.freeSockets).flatMap(sockets => sockets ?? [])
    // The agent is added again when it next keeps a connection.
    if (!free.length) registry.agents.delete(agent)
    idle.push(...free.filter(({ remotePort }) => remotePort && registry.ports.has(remotePort)))
  }
  return idle
}
