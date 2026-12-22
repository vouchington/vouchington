import { navigateTo } from 'vouchington-tooling/playwright'
import { expect, test } from '../../helpers/test.mts'
import { withCleanUser } from '../../helpers/auth.mts'
import { expectStableLayout } from '../../helpers/layout-shift.mts'

// A slow connection can end a chunk anywhere in the served HTML. This writes a real signed-in
// document in parts, split right after the search button, and paints in between.
for (const [title, width, height] of [
  ['signed-in navbar search stays put while the actions arrive on desktop', 1280, 800],
  ['signed-in navbar search stays put while the actions arrive on a phone', 390, 844],
] as const) {
  test(title, async ({ page }) => {
    await withCleanUser(page)
    await page.setViewportSize({ width, height })
    const session = await page.context().newCDPSession(page)
    await session.send('Emulation.setCPUThrottlingRate', { rate: 4 })
    const response = await page.request.get('/posts')
    await expect(response).toBeOK()
    const html = (await response.text()).replaceAll(/<script[\s\S]*?<\/script>/g, '')
    const head = html.indexOf('</head>')
    const search = html.indexOf('data-pw="navbar-search-button"')
    expect(search).toBeGreaterThan(head)
    const split = html.indexOf('</button>', search) + '</button>'.length

    await page.route('**/streamed-document', route =>
      route.fulfill({ contentType: 'text/html', body: '' }),
    )
    await navigateTo(page, '/streamed-document')
    // The position of the search button as first painted, or null while it is not painted.
    const painted = await page.evaluate(
      async ([start, first, rest]) => {
        const settle = async () => {
          await document.fonts.ready
          await new Promise<void>(resolve => {
            requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
          })
        }
        /* oxlint-disable react-doctor/no-document-write, typescript/no-deprecated -- writing a document in parts is how this test streams it through the real HTML parser */
        document.open()
        document.write(start)
        await Promise.all(
          [...document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]')].map(
            link =>
              new Promise<void>(resolve => {
                if (link.sheet) resolve()
                else link.addEventListener('load', () => resolve())
              }),
          ),
        )
        document.write(first)
        await settle()
        // The fonts load once text uses them, so settle again with them applied.
        await settle()
        const button = document.querySelector('[data-pw="navbar-search-button"]')
        const early = button?.checkVisibility({ visibilityProperty: true })
          ? button.getBoundingClientRect().x
          : null
        document.write(rest)
        document.close()
        /* oxlint-enable react-doctor/no-document-write, typescript/no-deprecated */
        await settle()
        return early
      },
      [html.slice(0, head), html.slice(head, split), html.slice(split)] as const,
    )

    await expect(page.getByTestId('navbar-write-button')).toBeVisible()
    const final = await page.getByTestId('navbar-search-button').boundingBox()
    expect([null, final?.x]).toContain(painted)
    await expectStableLayout(page)
  })
}
