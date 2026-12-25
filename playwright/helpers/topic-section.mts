import { expect, type Locator, type Page } from './test.mts'

/** A topic page with one section shows its name as a heading in place of the tab bar. */
export async function expectLoneTopicSection(page: Page, name: string | RegExp): Promise<void> {
  await expect(page.getByTestId('topic-detail-section-heading')).toHaveText(name)
  await expect(page.getByTestId('entity-menubar-nav')).toHaveCount(0)
}

export const topicSectionNames = {
  posts: 'Posts',
  reviews: 'Reviews',
  experiences: 'Experiences',
  latest: 'Latest',
  news: 'News',
}

/**
 * Signed out, a topic with nothing in it has one section, named by a heading. Sources also have
 * Latest and referral programs Referral Links, so those keep the tab bar.
 */
export async function expectEmptyTopicSection(
  page: Page,
  section: keyof typeof topicSectionNames,
  tab: Locator,
): Promise<void> {
  if (/^\/(referral-program|source)\//.test(new URL(page.url()).pathname)) {
    await expect(tab).toHaveAttribute('aria-current', 'page')
  } else {
    await expectLoneTopicSection(page, topicSectionNames[section])
  }
}

/** The section a topic's title link opens when the topic has nothing in it. */
export async function expectLoneRootSection(
  page: Page,
  rootTab: 'posts' | 'referral-links',
): Promise<void> {
  if (rootTab === 'posts') {
    await expectLoneTopicSection(page, topicSectionNames.posts)
    return
  }
  // Referral Links has its own page heading, so nothing stands in for the tab bar.
  await expect(page.getByTestId('referral-links-page-heading')).toBeVisible()
  await expect(page.getByTestId('topic-detail-section-heading')).toHaveCount(0)
  await expect(page.getByTestId('entity-menubar-nav')).toHaveCount(0)
}

export const emptyTopicTitles = {
  posts: 'No posts found',
  reviews: 'No posts found',
  experiences: 'No experiences found',
  latest: 'No news found',
  news: 'No news found',
}
