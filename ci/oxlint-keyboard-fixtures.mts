export const metaChord = 'playwright-no-meta-chord'
const fixtureProbes = [
  '@playwright/test',
  '../helpers/test.mts',
  '../../helpers/test.mts',
  '../../playwright/helpers/test.mts',
  './tag-voting-helpers.mts',
].map((fixture, index): [string, string, string[]] => [
  `playwright/tests/keys-${index}.spec.mts`,
  `import { test } from '${fixture}'
  test('keyboard', async ({ page }) => {
    const input = page.getByTestId('input')
    await input.press('Meta+Enter')
    await input.press('Meta+Enter', { delay: 10 })
    await page.keyboard.press('Shift+Meta+Enter')
  })`,
  [metaChord, metaChord, metaChord],
])
const portableKeys = `import type { Locator } from '@playwright/test'
export async function submit(input: Locator) {
  await input.press('ControlOrMeta+Enter')
  await input.press('Shift+ControlOrMeta+Enter')
}`

export const keyboardProbes: Array<[string, string, string[]]> = [
  ...fixtureProbes,
  ['playwright/tests/portable.spec.mts', portableKeys, []],
]
