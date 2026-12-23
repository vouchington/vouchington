import { buildAbsoluteUrl as absoluteUrl } from '@vouchington/utils/seo-metadata'

export const SITE_NAME = 'Vouchington'
export const SITE_ORIGIN = 'https://voucha.ai'
export const SITE_DESCRIPTION =
  // ast-grep-ignore: web-english -- for search engines and link previews, which use the English page
  'Vouchington is a social trust network. News, reviews, and recommendations from the people and sources you trust.'

export function buildAbsoluteUrl(path: string = '/'): string {
  return absoluteUrl(SITE_ORIGIN, path)
}
