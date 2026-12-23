import { expect, test } from '../../helpers/test.mts'
import { AUTH_STATE } from '../../helpers/auth-state.mts'

const SIGNED_OUT_REDIRECTS = [
  { path: '/topics/create', status: 307, location: '/' },
  { path: '/posts/review-queue', status: 307, location: '/' },
  { path: '/topics/aliases', status: 307, location: '/' },
  {
    path: '/domains/compare?hostnames=EXAMPLE.COM',
    status: 308,
    location: '/domains/compare?hostnames=example.com',
  },
] as const

test.describe('Signed-out documents', () => {
  test('answers a redirect with its real status', async ({ request }) => {
    const answers = await Promise.all(
      SIGNED_OUT_REDIRECTS.map(async ({ path }) => {
        const response = await request.get(path, { maxRedirects: 0 })
        return { path, status: response.status(), location: response.headers()['location'] }
      }),
    )

    expect(answers).toStrictEqual(SIGNED_OUT_REDIRECTS)
  })
})

test.describe('Signed-out list documents', () => {
  test('has no list fallback', async ({ page }) => {
    const response = await page.goto('/topics')

    expect(response?.status()).toBe(200)
    expect(await response?.text()).not.toContain('topic-list-rows-skeleton')
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await expect(page.getByTestId('topic-list-rows-skeleton')).toHaveCount(0)
  })
})

test.describe('Signed-in documents', () => {
  test.use({ storageState: AUTH_STATE })

  test('streams a list page behind its skeleton', async ({ page }) => {
    const response = await page.request.get('/topics')
    const body = await response.text()

    expect(response.status()).toBe(200)
    expect(body).not.toContain('data-pw="navbar-signin-link"')
    // The list's own fallback: sidebar boundaries cannot satisfy this.
    expect(body).toContain('topic-list-rows-skeleton')
  })
})
