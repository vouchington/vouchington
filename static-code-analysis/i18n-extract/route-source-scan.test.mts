import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, onTestFinished } from 'vitest'
import { assertScannableWebAliases, quotedAliasesByFile } from './route-source-scan.mts'

async function scan(files: Record<string, string>) {
  const root = await mkdtemp(join(tmpdir(), 'route-source-scan-'))
  onTestFinished(() => rm(root, { recursive: true, force: true }))
  await Promise.all(
    Object.entries(files).map(([file, content]) => writeFile(join(root, file), content)),
  )
  return Object.fromEntries(await quotedAliasesByFile(root, Object.keys(files)))
}

describe('quotedAliasesByFile', () => {
  it('collects single-quoted, double-quoted and template alias literals by file', async () => {
    expect(
      await scan({
        'page.tsx': 't(\'extracted.page.title\'); const a = "nav.home"',
        'lib.ts':
          "const b = `shared.label.format`; const c = 'moderation.staffActions.queue_pause'",
      }),
    ).toEqual({
      'page.tsx': new Set(['extracted.page.title', 'nav.home']),
      'lib.ts': new Set(['shared.label.format', 'moderation.staffActions.queue_pause']),
    })
  })

  it('ignores comments, property access, sentences and other namespaces', async () => {
    expect(
      await scan({
        'page.tsx':
          "// 'extracted.page.title'\nconst key = nav.home; const s = 'see nav.home'; const o = 'zzz.one'",
      }),
    ).toEqual({})
  })

  it('skips files that are not TypeScript or JavaScript', async () => {
    expect(await scan({ 'data.json': '{"label": "nav.home"}' })).toEqual({})
  })

  it('fails instead of dropping aliases from a file it cannot parse', async () => {
    await expect(scan({ 'page.tsx': "t('nav.home'" })).rejects.toThrow(
      'Could not read string literals:\npage.tsx',
    )
  })
})

describe('assertScannableWebAliases', () => {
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
