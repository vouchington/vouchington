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
// The shipped toggle hangs from a wrapper with no height.
const TOGGLE = (top: number, left = 0) =>
  `<div style="height:0;position:relative"><button data-pw="aside-toggle-button" style="position:absolute;top:${top}px;left:${left}px;width:44px;height:44px"><svg style="width:16px;height:16px"></svg></button></div>`
const HEADING = '<h1 style="margin:0">A long breadcrumb or title</h1>'
const LONG = 'long '.repeat(30)
const CLIPPED = 'width:40px;overflow:hidden;white-space:nowrap'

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
    broken: `${TOGGLE(0)}${HEADING}`,
    fixed: `${TOGGLE(200)}${HEADING}`,
  },
  {
    // Card titles render a div, so the check cannot depend on the tag.
    defect: 'aside toggle covers text in div',
    broken: `${TOGGLE(-8)}<div>A card title that runs under it</div>`,
    fixed: `${TOGGLE(200)}<div>A card title that runs under it</div>`,
  },
  {
    // The link is under the tap target but clear of the icon in its middle.
    defect: 'aside toggle covers a',
    broken: `${TOGGLE(0)}<a href="/x" style="display:block;width:8px;height:40px"></a>`,
    fixed: `${TOGGLE(200)}<a href="/x" style="display:block;width:8px;height:40px"></a>`,
  },
  {
    // The toggle sits past the clipped width and inside the full width of the same line.
    defect: 'aside toggle covers text in p',
    broken: `${TOGGLE(-8, 100)}<p style="margin:0;white-space:nowrap">${LONG}</p>`,
    fixed: `${TOGGLE(-8, 100)}<p style="margin:0;${CLIPPED}">${LONG}</p>`,
  },
  {
    defect: 'aside toggle takes layout height',
    broken:
      '<div><button data-pw="aside-toggle-button" style="width:44px;height:44px"></button></div>',
    fixed: TOGGLE(0),
  },
  {
    defect: 'div offers only one choice',
    broken: '<div role="radiogroup"><button role="radio">Email</button></div>',
    fixed: '<div role="radiogroup"><button role="radio" disabled>Email</button></div>',
  },
  {
    defect: 'select offers only one choice',
    broken: '<select><option disabled>Choose</option><option>Email</option></select>',
    fixed: '<select><option>Email</option><option>Passkey</option></select>',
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
