const IPV6_GROUPS = 8
const NETWORK_GROUPS = 4

/**
 * The address a rate limit counts by. One IPv6 subscriber controls at least a /64, so each IPv6
 * address counts as its /64 network. IPv4 addresses, including IPv4-mapped IPv6, count whole.
 */
export function getRateLimitIp(ip: string): string {
  if (!ip.includes(':')) return ip
  const groups = parseIpv6Groups(ip)
  if (!groups) return ip
  if (groups.slice(0, 5).every(group => group === 0) && groups[5] === 0xffff) {
    return [groups[6]! >> 8, groups[6]! & 0xff, groups[7]! >> 8, groups[7]! & 0xff].join('.')
  }
  const network = groups.slice(0, NETWORK_GROUPS).map(group => group.toString(16))
  return `${network.join(':')}::/64`
}

/** The URL parser validates and canonicalizes the address, and exists in Node and Workers. */
function parseIpv6Groups(ip: string): number[] | null {
  const url = `http://[${ip.split('%')[0]}]`
  if (!URL.canParse(url)) return null
  const [head = '', tail] = new URL(url).hostname.slice(1, -1).split('::')
  const start = toGroups(head)
  if (tail === undefined) return start
  const end = toGroups(tail)
  return [...start, ...Array<number>(IPV6_GROUPS - start.length - end.length).fill(0), ...end]
}

function toGroups(text: string): number[] {
  return text === '' ? [] : text.split(':').map(group => Number.parseInt(group, 16))
}
