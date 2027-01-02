import { isPublicHostname } from '@modules/utils/urls'

export type ParsedWebSearchQuery = {
  /** The query without its `site:` term. */
  text: string
  /** Hostname from `site:example.com`; its subdomains match too. */
  site: string | null
}

const SITE_TERM = /(^|\s)site:\s?(\S+)/i

/** Reads the first `site:` term. One that names no valid public hostname stays search text. */
export function parseWebSearchQuery(query: string): ParsedWebSearchQuery {
  const trimmed = query.trim()
  const match = SITE_TERM.exec(trimmed)
  const site = match ? toSiteHostname(match[2]!) : null
  if (!match || !site) return { text: trimmed, site: null }
  const text = `${trimmed.slice(0, match.index)} ${trimmed.slice(match.index + match[0].length)}`
  return { text: text.replace(/\s+/g, ' ').trim(), site }
}

/** `www.` is dropped so that `site:www.example.com` finds the whole site. */
function toSiteHostname(value: string): string | null {
  const href = /^https?:\/\//i.test(value) ? value : `https://${value}`
  if (!URL.canParse(href)) return null
  const hostname = new URL(href).hostname.replace(/^www\./, '').replace(/\.$/, '')
  return hostname.includes('.') && /^[a-z0-9.-]+$/.test(hostname) && isPublicHostname(hostname)
    ? hostname
    : null
}

/** Labels reversed, as `url_hostnames.reversed_hostname` stores them. */
export function reverseHostnameLabels(hostname: string): string {
  return hostname.split('.').toReversed().join('.')
}
