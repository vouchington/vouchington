import { buildAbsoluteUrl as absoluteUrl } from '@vouchington/utils/seo-metadata'

export const SITE_NAME = 'Vouchington'
export const SITE_ORIGIN = 'https://voucha.ai'

export function buildAbsoluteUrl(path: string = '/'): string {
  return absoluteUrl(SITE_ORIGIN, path)
}
