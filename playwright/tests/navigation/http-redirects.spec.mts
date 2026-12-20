import { randomSuffix } from 'vouchington-tooling/playwright'
import { expect, test } from '../../helpers/test.mts'
import { loginAsUser } from '../../helpers/auth.mts'
import { createEligibleTestUser } from '../../helpers/contribution-users.mts'

test.describe('HTTP redirects for anonymous visitors', () => {
  redirectTests()
})

test.describe('HTTP redirects for non-admins', () => {
  test.beforeEach(async ({ page }) => {
    const user = await createEligibleTestUser(`pw-redirect-${randomSuffix()}`)
    await loginAsUser(page, user.id)
  })

  redirectTests()
})

function redirectTests() {
  test('admin pages redirect to home before streaming', async ({ page }) => {
    for (const path of ['/topics/create', '/topics/aliases', '/posts/review-queue']) {
      const response = await page.request.get(path, { maxRedirects: 0 })
      expect(response.status(), path).toBe(307)
      expect(new URL(response.headers().location, response.url()).pathname).toBe('/')
    }
  })

  test('domain comparison redirects only noncanonical hostnames', async ({ page }) => {
    const response = await page.request.get('/domains/compare?hostnames=EXAMPLE.COM', {
      maxRedirects: 0,
    })
    expect(response.status()).toBe(308)
    const canonical = '/domains/compare?hostnames=example.com'
    expect(new URL(response.headers().location, response.url()).href).toBe(
      new URL(canonical, response.url()).href,
    )
    const destination = await page.request.get(canonical, { maxRedirects: 0 })
    expect(destination.status()).toBe(200)
  })
}
