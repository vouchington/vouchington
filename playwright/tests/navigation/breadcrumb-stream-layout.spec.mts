import { expect, test } from '../../helpers/test.mts'
import { withCleanUser } from '../../helpers/auth.mts'

test('signed-in explore content stays put while the breadcrumb list arrives', async ({ page }) => {
  await withCleanUser(page)
  const response = await page.request.get('/explore/communities')
  await expect(response).toBeOK()
  // Isolate the HTML parser from hydration. The opening nav can end a network chunk.
  const html = (await response.text()).replaceAll(/<script[\s\S]*?<\/script>/g, '')
  const nav = html.indexOf('data-pw="breadcrumb-nav"')
  expect(nav).toBeGreaterThan(0)
  const split = html.indexOf('>', nav) + 1

  await page.route('**/streamed-document', route =>
    route.fulfill({ contentType: 'text/html', body: '' }),
  )
  const blank = await page.goto('/streamed-document')
  expect(blank?.status()).toBe(200)
  const positions = await page.evaluate(
    async ([first, rest]) => {
      const top = () => {
        const wrapper = document.querySelector('[data-pw="page-content-wrapper"]')
        if (!wrapper) throw new Error('Missing explore content wrapper')
        return wrapper.getBoundingClientRect().top
      }
      /* oxlint-disable react-doctor/no-document-write, typescript/no-deprecated -- feed the real HTML parser in two parts */
      document.open()
      document.write(first)
      await Promise.all(
        [...document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]')].map(
          link =>
            new Promise<void>(resolve => {
              if (link.sheet) resolve()
              else link.addEventListener('load', () => resolve())
            }),
        ),
      )
      await new Promise<void>(resolve => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
      })
      const before = top()
      document.write(rest)
      document.close()
      /* oxlint-enable react-doctor/no-document-write, typescript/no-deprecated */
      return { before, after: top() }
    },
    [html.slice(0, split), html.slice(split)] as const,
  )
  expect(positions.before).toBe(positions.after)
})
