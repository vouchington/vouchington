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

// Margins are read inside the content column that the root layout renders.
const COLUMN = (content: string, style = '') =>
  `<style>body{margin:0}main{padding:0 16px}</style><div data-pw="content-container" style="${style}">${content}</div>`
const CARD = (content: string) =>
  `<div data-pw="card" style="border:1px solid"><div style="padding:16px">${content}</div></div>`
/** A bordered box with side padding of its own. */
const BOX = (padding: string, content: string) =>
  `<div style="border:1px solid;padding:${padding}">${content}</div>`
const SHELL = (margin: string, marker = '') =>
  `<div data-pw="my-page-shell" ${marker} style="margin:${margin}"><p>a</p></div>`
/** A page header: the title beside an action. */
const ROW = (content: string) =>
  `<div style="display:flex;justify-content:space-between"><div>${content}</div><button>New</button></div>`
const WITH_ASIDE = (gap: number) =>
  COLUMN(
    `<div data-pw="page-content-wrapper" style="display:flex"><div style="flex:1"><p>a</p></div><aside style="width:100px;margin-left:${gap}px">b</aside></div>`,
  )

/** A search field beside a select and a checkbox filter, as on a list page. */
const FILTERS = (select: number, checkbox: number) =>
  `<form style="display:flex;align-items:center"><div data-pw="search-input-shell" style="height:36px"><button style="height:16px">x</button></div><button data-pw="sort" style="height:${select}px">Sort</button><label data-label style="height:${checkbox}px"><button data-pw="only-new" style="height:16px"></button>New</label></form><button style="height:24px">Below</button>`

const fixtures = [
  {
    defect: '[data-pw=sort] is 44px high beside a 36px search field',
    broken: FILTERS(44, 36),
    fixed: FILTERS(36, 36),
  },
  {
    defect: '[data-pw=only-new] is 28px high beside a 36px search field',
    broken: FILTERS(36, 28),
    fixed: FILTERS(36, 36),
  },
  {
    defect: 'page is not in the content column of the root layout',
    broken: '<style>body{margin:0}main{padding:0}</style><p>a</p>',
    fixed: COLUMN('<p>a</p>'),
  },
  {
    defect: 'page margins differ: 16px left, 24px right',
    broken: COLUMN('<p>a</p>', 'margin-right:8px'),
    fixed: COLUMN('<p>a</p>'),
  },
  {
    defect: 'page margins are 24px',
    broken: COLUMN('<p>a</p>', 'margin:0 8px'),
    fixed: COLUMN('<p>a</p>'),
  },
  {
    defect: 'padding adds up to 32px left, 32px right: deep',
    broken: COLUMN(CARD('<p>a</p><div style="padding:0 16px"><p>deep</p></div>')),
    // A visible box explains the second inset, and a list indents only its marker side.
    fixed: COLUMN(
      CARD(
        '<p>a</p><div style="padding:0 16px;background:#eee"><p>deep</p></div><ul style="padding-left:40px"><li>b</li></ul>',
      ),
    ),
  },
  {
    defect: 'padding adds up to 32px left, 32px right: link',
    broken: COLUMN(CARD('<p>a</p><div style="padding:0 16px"><a href="/x">link</a></div>')),
    // A link's own padding is the area to click.
    fixed: COLUMN(CARD('<p>a</p><a href="/x" style="padding:0 8px">link</a>')),
  },
  {
    defect: 'padding adds up to 24px left, 24px right: no ring',
    broken: COLUMN(
      CARD('<p>a</p><p><span style="padding:0 8px;box-shadow:#0000 0 0 0 0">no ring</span></p>'),
    ),
    fixed: COLUMN(
      CARD(
        '<p>a</p><p><span style="padding:0 8px;box-shadow:#0000 0 0 0 0,inset 0 0 0 1px #888">ring</span></p>',
      ),
    ),
  },
  {
    defect: 'aside gap is 24px',
    broken: WITH_ASIDE(24),
    fixed: WITH_ASIDE(16),
  },
  {
    defect: 'aside gap is -24px',
    broken: WITH_ASIDE(-24),
    fixed: WITH_ASIDE(16),
  },
  {
    defect: 'page content is inset by 20px left, 20px right',
    broken: COLUMN('<div style="margin:0 20px"><p>a</p></div>'),
    // Only the settings shell may center its content.
    fixed: COLUMN(SHELL('0 20px', 'data-centered')),
  },
  {
    defect: 'page content is inset by 20px left, 40px right',
    broken: COLUMN(SHELL('0 40px 0 20px', 'data-centered')),
    fixed: COLUMN(SHELL('0 30px', 'data-centered')),
  },
  {
    // The shell of a page that is not a settings page.
    defect: 'page content is inset by 24px left, 24px right',
    broken: COLUMN(SHELL('0 24px')),
    fixed: COLUMN(SHELL('0')),
  },
  {
    defect: 'block is inset by 20px left, 20px right: body',
    broken: COLUMN(`${HEADING}<div><div style="margin:0 20px"><p>body</p></div></div>`),
    // Centred messages and items in a row have spacing of their own.
    fixed: COLUMN(
      `${HEADING}<div><p>body</p></div><p style="padding:0 12px;text-align:center">None</p><div style="display:flex;justify-content:center;padding:0 8px">→</div><div style="display:flex"><div style="padding:0 12px">tab</div></div>`,
    ),
  },
  {
    defect: 'page content is inset by 16px left, 16px right',
    broken: COLUMN('<div style="padding:0 16px"><p>a</p></div>'),
    // Centred text and a padded card are not page margins.
    fixed: COLUMN(`<p style="text-align:center">a</p>${CARD('<p>b</p>')}`),
  },
  {
    defect: 'page content is inset by 0px left, 16px right',
    broken: COLUMN('<div style="padding-right:16px"><p>a</p></div>'),
    // A header that leaves room for the aside toggle, over a centred empty message.
    fixed: COLUMN(
      '<div style="padding-right:48px"><p>a</p></div><div style="padding:0 16px;text-align:center"><p>None</p></div>',
    ),
  },
  {
    // The article dialog had this shape: a second card around all of the first one's content.
    defect: 'card content is inset by 32px left, 32px right: text',
    broken: COLUMN(CARD(CARD('<p>text</p>'))),
    fixed: COLUMN(CARD(`<p>title</p>${CARD('<p>text</p>')}`)),
  },
  {
    defect: 'block is inset by 20px left, 20px right: intro',
    broken: COLUMN(ROW('<h1>Title</h1><p style="margin:0 20px">intro</p>')),
    fixed: COLUMN(ROW('<h1>Title</h1><p>intro</p>')),
  },
  {
    // The main item of a row, such as the text beside a button, has padding of its own.
    defect: 'block is inset by 12px left, 12px right: wide',
    broken: COLUMN(
      `${HEADING}<div style="display:flex"><div style="flex:1;padding:0 12px">wide</div><b>x</b></div>`,
    ),
    fixed: COLUMN(
      `${HEADING}<div style="display:flex"><div style="flex:1">wide</div><b>x</b></div><div style="display:flex"><div style="flex:1;padding:0 12px;text-align:center">centred</div><b>x</b></div>`,
    ),
  },
  {
    defect: 'box content is 12px from its edge: text',
    broken: COLUMN(BOX('12px', '<p>text</p>')),
    // A button's label lines up through its negative margin, and a box in a box may be tighter.
    // A badge is a label however wide it is.
    fixed: COLUMN(
      `${BOX(
        '16px',
        `<p>text</p><button style="border:0;margin-left:-8px;padding:0 8px">Act</button>${BOX('12px', 'small')}`,
      )}<div data-slot="badge" style="border:1px solid;padding:0 8px">label</div>`,
    ),
  },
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
          const margins = fixed.includes('content-container')
          await page.setContent(`<main>${broken}</main>`)
          expect(await readLayoutViolations(page.getByRole('main'), { margins })).toStrictEqual([
            defect,
          ])
          await page.setContent(`<main>${fixed}</main>`)
          expect(await readLayoutViolations(page.getByRole('main'), { margins })).toStrictEqual([])
        }
      })
    })
  }
})
