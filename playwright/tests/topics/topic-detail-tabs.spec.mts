import { navigateTo } from '../../helpers/hydration.mts'
import { expect, test } from '../../helpers/test.mts'

// Seed data IDs — topics are displayed as "cards" in the UI (URL: /card/:id)
const CHASE_TOPIC_ID = '019c64e6-f710-74cb-b36d-130af8ff1067'
const CHASE_TOPIC_SLUG = 'chase-sapphire-preferred'
const AMEX_TOPIC_ID = '019c64e6-f713-7bf3-8b1e-a869aa7c9cf1'
const VENTURE_TOPIC_ID = '019c64e6-f716-722f-b05c-f4c4f7b93cd0'

test.describe('Topic Detail Menubar', () => {
  // Requires seed data:
  // - "Chase Sapphire Preferred" card with discussions, reviews, and experiences
  // - "American Express Gold" card with reviews and discussions (but no experiences)
  // - "Capital One Venture" card with no content (empty state)

  test('opens Experiences first and follows a timeline dot to its report', async ({ page }) => {
    await navigateTo(page, `/card/${CHASE_TOPIC_ID}`)
    await expect(page).toHaveURL(`/card/${CHASE_TOPIC_SLUG}/experiences`)
    await expect(page.getByTestId('topic-detail-tab-experiences')).toHaveAttribute(
      'aria-current',
      'page',
    )
    await expect(page.getByRole('region', { name: 'Recent public outcomes' })).toBeVisible()
    const timeline = page.getByRole('region', { name: 'Experience timeline' })
    await expect(timeline.getByRole('link')).toHaveCount(2)
    await timeline.getByRole('link', { name: /Approval experience.*Approved/ }).click()
    await expect(page).toHaveURL('/experience/approval-experience')
  })

  test('opens the first populated tab when there are no experiences', async ({ page }) => {
    await navigateTo(page, `/card/${AMEX_TOPIC_ID}`)
    await expect(page).toHaveURL('/card/american-express-gold/posts')
    await expect(page.getByTestId('topic-detail-tab-posts')).toHaveAttribute('aria-current', 'page')
    await expect(page.getByTestId('topic-detail-tab-experiences')).toHaveCount(0)
  })

  test('opens a tab with the keyboard', async ({ page }) => {
    await navigateTo(page, `/card/${CHASE_TOPIC_ID}/experiences`)
    await page.getByTestId('topic-detail-tab-experiences').focus()
    await page.keyboard.press('ArrowRight')
    const posts = page.getByTestId('topic-detail-tab-posts')
    await expect(posts).toBeFocused()

    await page.keyboard.press('Enter')
    await expect(page).toHaveURL(`/card/${CHASE_TOPIC_SLUG}/posts`)
  })

  test('displays navigation items for card with content', async ({ page }) => {
    const requests: string[] = []
    page.on('request', request => {
      requests.push(request.url())
    })

    // Navigate directly to card's posts tab using known seed ID
    await navigateTo(page, `/card/${CHASE_TOPIC_ID}/posts`)

    // Verify URL is on posts tab
    await expect(page).toHaveURL(/\/card\/[^/]+\/posts/)

    // Verify navigation is visible
    await expect(page.getByTestId('entity-menubar-nav')).toBeVisible()

    // Verify specific items exist with counts in their label
    await expect(page.getByTestId('topic-detail-tab-posts')).toHaveText(/Posts \(\d+\+?\)/)
    await expect(page.getByTestId('topic-detail-tab-reviews')).toHaveText(/Reviews \(\d+\+?\)/)
    await expect(page.getByTestId('topic-detail-tab-experiences')).toHaveText(
      /Experiences \(\d+\+?\)/,
    )

    expect(requests.some(url => url.includes('/api/v1/rss-feeds?topic='))).toBe(false)
    expect(
      requests.some(
        url =>
          url.includes('/api/v1/posts?') &&
          url.includes('limit=1') &&
          (url.includes('topics=') || url.includes('review_topic=')),
      ),
    ).toBe(false)
  })

  test('shows available navigation items for card with partial content', async ({ page }) => {
    // American Express Gold has reviews and discussions but no experiences
    await navigateTo(page, `/card/${AMEX_TOPIC_ID}/reviews`)

    // Verify on reviews tab
    await expect(page).toHaveURL(/\/card\/[^/]+\/reviews/)

    // Verify navigation is visible
    await expect(page.getByTestId('entity-menubar-nav')).toBeVisible()

    // Reviews item should be visible (AMEX has 4 reviews)
    await expect(page.getByTestId('topic-detail-tab-reviews')).toHaveText(/Reviews \(\d+\+?\)/)

    // Posts item should be visible (AMEX has 1 discussion)
    await expect(page.getByTestId('topic-detail-tab-posts')).toHaveText(/Posts \(\d+\+?\)/)

    // Experiences item should not be in the DOM at all (AMEX has no experiences)
    await expect(page.getByTestId('topic-detail-tab-experiences')).toHaveCount(0)
  })

  test('handles card with no content (empty state)', async ({ page }) => {
    // Navigate to card with no content — redirects to /posts via getDefaultTopicSubpage
    await navigateTo(page, `/card/${VENTURE_TOPIC_ID}/posts`)

    // Should show empty state on posts tab
    await expect(page).toHaveURL(/\/card\/[^/]+\/posts/)

    // Signed out, Posts is the only section here, so a heading names it instead of a tab bar
    await expect(page.getByTestId('topic-detail-section-heading')).toHaveText('Posts')
    await expect(page.getByTestId('entity-menubar-nav')).toHaveCount(0)

    // Other count-driven items must not appear for a topic with no content
    await expect(page.getByTestId('topic-detail-tab-reviews')).toHaveCount(0)
    await expect(page.getByTestId('topic-detail-tab-experiences')).toHaveCount(0)
    await expect(page.getByTestId('topic-detail-tab-latest')).toHaveCount(0)
    await expect(page.getByTestId('topic-detail-tab-news')).toHaveCount(0)
  })

  test('tab links preserve slug in URL when navigating between tabs', async ({ page }) => {
    await navigateTo(page, `/card/${CHASE_TOPIC_SLUG}/posts`)

    // Click Reviews tab — href must use slug, not UUID
    await page.getByTestId('topic-detail-tab-reviews').click()
    await expect(page).toHaveURL(`/card/${CHASE_TOPIC_SLUG}/reviews`)

    // Click Experiences tab — still slug
    await page.getByTestId('topic-detail-tab-experiences').click()
    await expect(page).toHaveURL(`/card/${CHASE_TOPIC_SLUG}/experiences`)
  })

  test('shows an empty Experiences tab only on its direct URL', async ({ page }) => {
    await navigateTo(page, `/card/${AMEX_TOPIC_ID}/experiences`)

    await expect(page.getByTestId('entity-menubar-nav')).toBeVisible()

    await expect(page.getByTestId('topic-detail-tab-experiences')).toHaveAttribute(
      'aria-current',
      'page',
    )
    await expect(page.getByText('No experiences found')).toBeVisible()

    // Navigate away to an item with content — Experiences should now be hidden
    await page.getByRole('menuitem', { name: /^Reviews/ }).click()

    await expect(page).toHaveURL(/\/card\/[^/]+\/reviews/)
    await expect(page.getByTestId('topic-detail-tab-experiences')).toHaveCount(0)
  })
})
