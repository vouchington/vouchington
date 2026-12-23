import { isHostname } from '@ts-shared/utils/urls'

const MAX_COMPARED_HOSTNAMES = 10

/**
 * Reads the hostnames to compare from a page address. A full web address counts as its hostname.
 * Anything else is left out, because the API refuses the whole request over one bad value.
 */
export function parseCompareHostnames(param: string): string[] {
  const hostnames = param.split(',').flatMap(value => {
    const text = value.trim()
    const hostname = text.includes('://') ? URL.parse(text)?.hostname : text
    return hostname && isHostname(hostname.toLowerCase()) ? [hostname] : []
  })
  return [...new Set(hostnames)].slice(0, MAX_COMPARED_HOSTNAMES)
}
