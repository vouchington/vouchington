import { expectStableLayout } from '@vouchington/playwright'
import { expect, test, type Page } from '../../helpers/test.mts'
import { withCleanUser } from '../../helpers/auth.mts'
import { navigateTo } from '../../helpers/hydration.mts'

// A slow connection can end a chunk anywhere in the served HTML. This writes a real document in
// parts, split right after the search button, and paints in between. It returns the position of the
// search button as first painted, or null while it is not painted.
async function paintSearchBeforeTheRestArrives(page: Page, width: number, height: number) {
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
  const blank = await page.goto('/streamed-document')
  expect(blank?.status()).toBe(200)
  // The position of the search button as first painted, or null while it is not painted.
  return page.evaluate(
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
}

for (const { width, height, signedInTitle, signedOutTitle, loginTitle } of [
  {
    width: 1280,
    height: 800,
    signedInTitle: 'signed-in navbar search stays put while the actions arrive on desktop',
    signedOutTitle: 'signed-out navbar search stays put while the sign-in link arrives on desktop',
    loginTitle: 'signed-out navbar search shows on the login page on desktop',
  },
  {
    width: 390,
    height: 844,
    signedInTitle: 'signed-in navbar search stays put while the actions arrive on a phone',
    signedOutTitle: 'signed-out navbar search stays put while the sign-in link arrives on a phone',
    loginTitle: 'signed-out navbar search shows on the login page on a phone',
  },
] as const) {
  test(signedInTitle, async ({ page }) => {
    await withCleanUser(page)
    const painted = await paintSearchBeforeTheRestArrives(page, width, height)

    await expect(page.getByTestId('navbar-write-button')).toBeVisible()
    const final = await page.getByTestId('navbar-search-button').boundingBox()
    expect([null, final?.x]).toContain(painted)
    await expectStableLayout(page, test.info())
  })

  test(signedOutTitle, async ({ page }) => {
    const painted = await paintSearchBeforeTheRestArrives(page, width, height)

    await expect(page.getByTestId('navbar-signin-link')).toBeVisible()
    const final = await page.getByTestId('navbar-search-button').boundingBox()
    expect([null, final?.x]).toContain(painted)
    await expectStableLayout(page, test.info())
  })

  // The sign-in link is not rendered on /login, so nothing follows search. The row must still show.
  test(loginTitle, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await navigateTo(page, '/login')

    await expect(page.getByTestId('navbar-signin-link')).toHaveCount(0)
    await expect(page.getByTestId('navbar-search-button')).toBeVisible()
  })
}
