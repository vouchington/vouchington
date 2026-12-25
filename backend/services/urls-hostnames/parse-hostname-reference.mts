import net from 'node:net'

const HOSTNAME_LABEL = /^(?!-)[a-z0-9-]+(?<!-)$/

/**
 * The stored form of a hostname typed by a person: lower case, IDNs as punycode. Null when the
 * value is not a bare hostname with well-formed labels.
 */
export function parseHostnameReference(value: string): string | null {
  const trimmed = value.trim()
  const ipv6 = /^\[([0-9a-f:.]+)\]$/i.exec(trimmed)
  if (ipv6) {
    // A private literal is well-formed and matches no stored row, so it answers not found.
    return net.isIPv6(ipv6[1]!) ? new URL(`https://${trimmed}`).hostname : null
  }
  if (!trimmed || /[\s/?#@:\\]/.test(trimmed)) return null
  try {
    // The URL table stores hostnames without trailing dots.
    const hostname = new URL(`https://${trimmed}`).hostname.replace(/(?<!\.)\.+$/, '')
    return hostname.split('.').every(label => HOSTNAME_LABEL.test(label)) ? hostname : null
  } catch {
    return null
  }
}
