/**
 * The route sweep's layout checks must report each defect and stay quiet on the fixed layout.
 * The markup is written here because no shipped page should have these defects.
 */
import { MOBILE_VIEWPORTS, DESKTOP_VIEWPORT } from '@vouchington/playwright'

import { readLayoutViolations } from '../../helpers/route-sweep/layout-invariants.mts'
import { expect, test } from '../../helpers/test.mts'

const DIVIDER = '<div data-pw="separator" data-orientation="horizontal" style="height:1px"></div>'
const TITLE = '<h1>Settings</h1>'
const TABS =
  '<div role="tablist"><button role="tab">One</button><button role="tab">Two</button></div>'
const TOGGLE = (top: number) =>
  `<button data-pw="aside-toggle-button" style="position:absolute;top:${top}px;left:0;width:44px;height:44px"></button>`

const fixtures = [
  {
    defect: 'page title is not above div',
    broken: `${TABS}${TITLE}`,
    fixed: `${TITLE}${TABS}`,
  },
  {
    defect: 'two dividers have nothing visible between them',
    broken: `<p>a</p>${DIVIDER}<section><div hidden>gone</div><span class="x"></span></section>${DIVIDER}<p>b</p>`,
    fixed: `<p>a</p>${DIVIDER}<p>shown</p>${DIVIDER}<p>b</p>`,
  },
  {
    defect: 'aside toggle covers text in h1',
    broken: `${TOGGLE(0)}<h1 style="margin:0">A long breadcrumb or title</h1>`,
    fixed: `${TOGGLE(200)}<h1 style="margin:0">A long breadcrumb or title</h1>`,
  },
  {
    // Truncated text keeps its full width in the DOM but is not painted under the toggle.
    defect: 'aside toggle covers text in p',
    broken: `${TOGGLE(0)}<p style="margin:0;white-space:nowrap">${'long '.repeat(30)}</p>`,
    fixed: `<div style="position:relative">${TOGGLE(0)}<p style="margin:0 0 0 60px;white-space:nowrap">x</p></div><p style="margin:60px 0 0;width:40px;overflow:hidden;white-space:nowrap">${'long '.repeat(30)}</p>`,
  },
  {
    defect: 'div offers only one choice',
    broken: '<div role="radiogroup"><button role="radio">Email</button></div>',
    fixed: '<div role="radiogroup"><button role="radio" disabled>Email</button></div>',
  },
]

test.describe('Route sweep layout checks', () => {
  for (const [name, viewport] of [
    ['desktop', DESKTOP_VIEWPORT],
    ['mobile', MOBILE_VIEWPORTS['iphone-se']],
  ] as const) {
    test.describe(name, () => {
      test('each defect is reported and its fixed layout is not', async ({ page }) => {
        await page.setViewportSize(viewport)
        for (const { defect, broken, fixed } of fixtures) {
          await page.setContent(`<main>${broken}</main>`)
          expect(await readLayoutViolations(page.getByRole('main'))).toStrictEqual([defect])
          await page.setContent(`<main>${fixed}</main>`)
          expect(await readLayoutViolations(page.getByRole('main'))).toStrictEqual([])
        }
      })
    })
  }
})
