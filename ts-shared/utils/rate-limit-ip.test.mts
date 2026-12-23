import { describe, expect, it } from 'vitest'
import { getRateLimitIp } from './rate-limit-ip.mts'

describe('getRateLimitIp', () => {
  it.each([
    ['an IPv4 address', '192.0.2.1', '192.0.2.1'],
    ['an IPv4-mapped address', '::ffff:192.0.2.1', '192.0.2.1'],
    ['an IPv4-mapped address in hex', '::ffff:c000:201', '192.0.2.1'],
    ['a compressed address', '2001:db8:1:2::1', '2001:db8:1:2::/64'],
    ['a full address', '2001:0DB8:0001:0002:aaaa:bbbb:cccc:dddd', '2001:db8:1:2::/64'],
    ['zeros inside the network', '2001:db8::1', '2001:db8:0:0::/64'],
    ['a trailing compression', '2001:db8:1:2::', '2001:db8:1:2::/64'],
    ['a zone id', 'fe80::1%eth0', 'fe80:0:0:0::/64'],
    ['a value that is not an address', 'not:an:address', 'not:an:address'],
    ['a missing address placeholder', 'unknown', 'unknown'],
  ])('counts %s by its network', (_name, ip, expected) => {
    expect(getRateLimitIp(ip)).toBe(expected)
  })

  it('separates neighboring /64 networks', () => {
    expect(getRateLimitIp('2001:db8:1:2::1')).not.toBe(getRateLimitIp('2001:db8:1:3::1'))
  })
})
