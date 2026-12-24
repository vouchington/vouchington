import { navigateTo } from '../../helpers/hydration.mts'
import { test, expect } from '../../helpers/test.mts'
import { AUTH_STATE } from '../../helpers/auth-state.mts'
import { setFeatureFlags } from '../../helpers/feature-flags.mts'
import { randomSuffix, requireTestValue } from '@vouchington/playwright'
import { insertTestPost, createTestUser } from '../../../backend/test-helpers/index.mts'

test.describe('Share on Bluesky', () => {
  test.use({ storageState: AUTH_STATE })

  test('opens the Bluesky composer with the title and link of a public post', async ({ page }) => {
    const suffix = randomSuffix()
    const author = requireTestValue(
      await createTestUser({ username: `pw-bluesky-share-${suffix}` }),
      'Failed to create post author',
    )
    const slug = `pw-bluesky-share-${suffix}`
    const title = `Lounge access compared ${suffix}`
    const postId = await insertTestPost({
      title,
      slug,
      createdById: author.id,
      markdown: 'Post for the Bluesky share test.',
      postType: 'discussion',
    })
    await setFeatureFlags(page, { fediverse: true })
    await navigateTo(page, `/discussion/${postId}`)

    const trigger = page.getByTestId('post-detail-overflow-trigger')
    await expect(trigger).toBeEnabled()
    await trigger.click()

    const href = await page.getByTestId('post-detail-share-bluesky').getAttribute('href')
    const composer = new URL(requireTestValue(href, 'Share link has no href'))
    expect(composer.origin + composer.pathname).toBe('https://bsky.app/intent/compose')
    expect(composer.searchParams.get('text')).toBe(
      `${title}\n\nhttps://voucha.ai/discussion/${slug}`,
    )
  })
})
