import { describe, expect, it } from 'vitest'
import { omitAtDefaultLocale, resolveEdgeUiLocale } from './edge-ui-locale.mts'

const requestWithAcceptLanguage = (acceptLanguage: string | null): Request =>
  new Request('https://voucha.ai/', {
    headers: acceptLanguage ? { 'accept-language': acceptLanguage } : {},
  })

describe('resolveEdgeUiLocale', () => {
  it('falls back to DEFAULT_UI_LOCALE without Accept-Language', () => {
    expect(resolveEdgeUiLocale(requestWithAcceptLanguage(null))).toBe('en')
  })

  it('uses Accept-Language', () => {
    expect(resolveEdgeUiLocale(requestWithAcceptLanguage('fr-CA'))).toBe('fr')
  })

  it('falls back to DEFAULT_UI_LOCALE when Accept-Language matches no supported locale', () => {
    expect(resolveEdgeUiLocale(requestWithAcceptLanguage('de, it'))).toBe('en')
  })
})

describe('omitAtDefaultLocale', () => {
  it('omits the default UI locale', () => {
    expect(omitAtDefaultLocale('en')).toBeUndefined()
  })

  it('includes a non-default UI locale', () => {
    expect(omitAtDefaultLocale('fr')).toBe('fr')
  })
})
