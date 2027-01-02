import { createBrowserErrorsFixture, randomSuffix, requireTestValue } from '@vouchington/playwright'
import { createTestUser, insertTestPost } from '../../../backend/test-helpers/index.mts'
import { playwrightTestTimeout } from '../../config/test-timeout.mts'
import { browserTestOptions } from '../../helpers/browser-test-options.mts'
import { AUTH_STATE } from '../../helpers/auth-state.mts'
import { waitForCommentTree } from '../../helpers/comments.mts'
import { navigateTo } from '../../helpers/hydration.mts'
import { expect, test } from '../../helpers/test.mts'

test.use({
  browserErrors: createBrowserErrorsFixture({
    ...browserTestOptions,
    assertTimeout: playwrightTestTimeout,
    allowlist: [
      ...browserTestOptions.allowlist,
      {
        type: 'requestfailed',
        pattern: /^net::ERR_INTERNET_DISCONNECTED$/,
        reason: 'The first reply is sent with the browser offline',
      },
    ],
  }),
  storageState: AUTH_STATE,
  allowErrorToasts: 'Asserts the failed offline comment toast',
})

test('a failed offline reply survives a link and can be sent after reconnecting', async ({
  page,
  context,
}) => {
  const suffix = randomSuffix()
  const author = requireTestValue(await createTestUser(), 'Failed to create discussion author')
  const postId = await insertTestPost({
    title: `Offline reply ${suffix}`,
    slug: `pw-offline-reply-${suffix}`,
    createdById: author.id,
    markdown: 'Reply to this discussion.',
    postType: 'discussion',
  })
  // Register before navigation so a chunk already loading when we disconnect
  // is also served from the real build. Keep the route until the last assertion.
  // API calls still use Chromium's offline network.
  await page.route(
    url => url.pathname.startsWith('/_next/static/chunks/') && url.pathname.endsWith('.js'),
    async route => {
      await route.fulfill({ response: await route.fetch() })
    },
  )
  await navigateTo(page, `/discussion/${postId}`)
  await waitForCommentTree(page.getByTestId('comment-tree'))
  const draft = `My reply ${suffix}`
  const textarea = page.getByTestId('root-comment-textarea')
  const submit = page.getByTestId('comment-reply-submit')
  await textarea.pressSequentially(draft)
  await expect(submit).toBeEnabled()
  // The suite's Turnstile stub normally succeeds even offline. Model a frame
  // that never calls back when reset without a connection.
  await page.evaluate(() => {
    const { turnstile } = window as Window & { turnstile?: { reset(id: string): void } }
    if (!turnstile) throw new Error('Expected the Turnstile stub')
    const reset = turnstile.reset
    turnstile.reset = id => {
      if (navigator.onLine) reset(id)
    }
  })
  await context.setOffline(true)
  try {
    await submit.click()
    await expect(page.getByText('Failed to post comment')).toBeVisible()
    await expect(submit).toBeDisabled()
    // Following a link would end on the offline page and drop the reply.
    await page.getByTestId('sidebar-nav-discussions').click()
    await page.getByRole('button', { name: 'Keep editing', exact: true }).click()
  } finally {
    await context.setOffline(false)
  }
  await expect(submit).toBeEnabled()
  await expect(textarea).toHaveValue(draft)
  await submit.click()
  await expect(page.getByTestId('comment-node-content').filter({ hasText: draft })).toBeVisible()
  // A chunk can still be loading here. Its route.fetch() would reject after the
  // test and crash the worker during the next one.
  await page.unrouteAll({ behavior: 'ignoreErrors' })
})
