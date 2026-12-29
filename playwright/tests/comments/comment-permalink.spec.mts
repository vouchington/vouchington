import { randomSuffix } from '@vouchington/playwright'
import { createTestUser, insertTestPost } from '../../../backend/test-helpers/index.mts'
import { navigateTo } from '../../helpers/hydration.mts'
import { test, expect } from '../../helpers/test.mts'

test('a permalink click survives the switch from a date to relative time', async ({ page }) => {
  const author = await createTestUser()
  const suffix = randomSuffix()
  const rootId = await insertTestPost({
    title: 'Discussion',
    slug: `pw-date-${suffix}`,
    createdById: author.id,
    markdown: 'Discussion',
    postType: 'discussion',
  })
  const id = await insertTestPost({
    title: '',
    slug: `pw-reply-${suffix}`,
    createdById: author.id,
    markdown: 'Reply',
    postType: 'comment',
    rootId,
    parentId: rootId,
  })

  // Hold hydration until the reader presses the server-rendered timestamp.
  const scripts = Promise.withResolvers<void>()
  await page.route('**/_next/static/**/*.js*', async route => {
    await scripts.promise
    await route.continue()
  })
  const link = page.getByTestId('comment-permalink-link')
  async function pressBeforeHydration() {
    try {
      await expect(link).toHaveText(/, \d{4}$/)
      // Press near the end of the date, beyond the shorter relative label.
      const position = await link.evaluate(element => ({
        x: element.clientWidth * 0.9,
        y: element.clientHeight / 2,
      }))
      await link.hover({ position })
      await page.mouse.down()
    } finally {
      scripts.resolve()
    }
  }

  await Promise.all([navigateTo(page, `/discussion/${rootId}`), pressBeforeHydration()])
  await expect(link).toHaveText('just now')
  await page.mouse.up()
  await expect(page).toHaveURL(new RegExp(`/comment/${id}$`))
})
