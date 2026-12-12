import { bestAcceptLanguageMatch } from '@ts-shared/languages/accept-language'
import { isExperienceLandingMarkdownPath } from '@ts-shared/route-classification'
import { DEFAULT_UI_LOCALE, type UiLocale } from '@ts-shared/languages/ui-locales'
import type { CacheAudience } from './cache-policy.mts'

/** Only cached responses without a uid-bearing session vary the cache key by UI locale. */
export function resolveEdgeUiLocale(request: Request): UiLocale {
  return bestAcceptLanguageMatch(request.headers.get('accept-language')) ?? DEFAULT_UI_LOCALE
}

/**
 * Omits `lang` from CachedOriginProps at the default UI locale so the anon
 * cache key gains no extra fan-out for the common (English) case.
 */
export function omitAtDefaultLocale(lang: UiLocale): UiLocale | undefined {
  return lang === DEFAULT_UI_LOCALE ? undefined : lang
}

export function resolveCacheUiLocale(
  request: Request,
  pathname: string,
  audience: CacheAudience,
): UiLocale | undefined {
  if (audience !== 'anon' && !isExperienceLandingMarkdownPath(pathname)) return undefined
  return omitAtDefaultLocale(resolveEdgeUiLocale(request))
}
