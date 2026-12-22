import { describe, expect, it } from 'vitest'
import { assertScannableWebAliases, quotedAliasesFromText } from './route-source-scan.mts'

describe('quotedAliasesFromText', () => {
  it('collects single-quoted, double-quoted, and backtick alias literals', () => {
    expect(
      quotedAliasesFromText(
        't(\'extracted.page.title\'); const a = "nav.home"; const b = `shared.label.format`',
      ),
    ).toEqual(new Set(['extracted.page.title', 'nav.home', 'shared.label.format']))
  })

  it('ignores unquoted alias-shaped tokens', () => {
    expect(quotedAliasesFromText('// extracted.page.title\nconst key = nav.home')).toEqual(
      new Set(),
    )
  })

  it('collects moderation staff-action labels so their routes deliver them', () => {
    expect(quotedAliasesFromText("const key = 'moderation.staffActions.queue_pause'")).toEqual(
      new Set(['moderation.staffActions.queue_pause']),
    )
  })

  it('recognizes the first segment of every supported web alias', () => {
    expect(() =>
      assertScannableWebAliases([
        'common.page.title',
        'copyright.page.title',
        'extracted.page.title',
        'moderation.page.title',
        'nav.page.title',
        'settings.page.title',
        'shared.page.title',
      ]),
    ).not.toThrow()
  })

  it('rejects unsupported namespaces even alongside recognized aliases', () => {
    expect(() =>
      assertScannableWebAliases(['nav.home', 'zzz.one', 'future.one', 'zzz.two']),
    ).toThrow(new Error('Web catalog namespaces are not scanned: future, zzz'))
  })

  it('rejects a catalog with no web aliases', () => {
    expect(() => assertScannableWebAliases([])).toThrow(new Error('No web catalog aliases found'))
  })
})
