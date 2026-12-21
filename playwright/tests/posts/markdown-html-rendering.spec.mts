import { navigateTo } from '../../helpers/hydration.mts'
import { expect, test, protectPlaywrightHookTimeouts, type Page } from '../../helpers/test.mts'
import { randomSuffix } from 'vouchington-tooling/playwright'
import {
  createTestUser,
  insertTestPost,
  insertTestTopic,
  setUserMarkdown,
  updateTopicMarkdown,
} from '../../../backend/test-helpers/index.mts'

let hostSlug = ''
let rootSlug = ''
let commentId = ''
let mentionUsername = ''
let topicSlug = ''
let topicName = ''
const CANONICAL_BASE_URL = 'https://voucha.ai'

test.beforeAll(async () => {
  protectPlaywrightHookTimeouts(test.info())
  const random = randomSuffix()

  const author = await createTestUser({ username: `md-author-${random}` })
  const mentionedUser = await createTestUser({ username: `md-target-${random}` })
  if (!author) throw new Error('createTestUser returned null for author')
  if (!mentionedUser?.username)
    throw new Error('createTestUser returned no username for mentionedUser')

  mentionUsername = mentionedUser.username
  topicSlug = `md-topic-${random}`
  topicName = `Markdown Topic ${random}`
  const topicId = await insertTestTopic({
    name: topicName,
    slug: topicSlug,
    createdById: author.id,
  })
  const wideTable = `| Label | Value |\n| --- | --- |\n| Row | ${'W'.repeat(180)} |`
  await setUserMarkdown(mentionedUser.id, wideTable)
  await updateTopicMarkdown(topicId, wideTable)
  rootSlug = `md-root-${random}`
  const rootPostId = await insertTestPost({
    title: `Markdown Root ${random}`,
    slug: rootSlug,
    createdById: author.id,
    markdown: 'Root content',
  })
  commentId = await insertTestPost({
    title: '',
    slug: `md-comment-${random}`,
    createdById: author.id,
    markdown: `Comment body\n\n${wideTable}`,
    postType: 'comment',
    rootId: rootPostId,
    parentId: rootPostId,
  })
  await insertTestPost({
    title: `Referenced Post ${random}`,
    slug: `md-ref-${random}`,
    createdById: author.id,
    markdown: 'Referenced content',
  })
  hostSlug = `md-host-${random}`
  await insertTestPost({
    title: `Markdown Host ${random}`,
    slug: hostSlug,
    createdById: author.id,
    markdown: [
      `Hello @${mentionUsername}`,
      `Topic #${topicSlug}`,
      `Post !md-ref-${random}`,
      `Comment !${CANONICAL_BASE_URL}/discussion/${rootSlug}/comment/${commentId}`,
      'Ignore email@test.com',
      'Ignore midword#topic',
    ].join('\n\n'),
  })
})

async function openMarkdownSurface(page: Page, path: string, width: number) {
  // Sweep each seeded layout directly to check overflow independently of navigation.
  await navigateTo(page, path)
  if (path.startsWith('/topic/') && width === 390) {
    await page.getByTestId('aside-toggle-button').click()
  }
}

test.describe('Markdown HTML Rendering', () => {
  test('wide Markdown tables scroll within comments, bios and topic descriptions', async ({
    page,
  }) => {
    for (const width of [390, 1440]) {
      await page.setViewportSize({ width, height: 900 })
      const topicPath = `/topic/${topicSlug}/posts`
      for (const path of [`/discussion/${rootSlug}`, `/user/${mentionUsername}`, topicPath]) {
        await openMarkdownSurface(page, path, width)
        const table = page.getByRole('table').filter({ hasText: 'Label' })
        await expect(table).toBeVisible()
        await expect(table).toHaveAttribute('tabindex', '0')
        await expect(table).toHaveCSS('overflow-x', 'auto')
        expect(await table.evaluate(element => element.scrollWidth > element.clientWidth)).toBe(
          true,
        )
        // The stable scrollbar gutter takes space out of the layout viewport.
        const { scrollWidth, clientWidth } = await page.evaluate(() => ({
          scrollWidth: document.documentElement.scrollWidth,
          clientWidth: document.documentElement.clientWidth,
        }))
        expect(scrollWidth, path).toBe(clientWidth)
      }
    }
  })

  test('validates mention links, leaves invalid text unlinked, and clicking @mention opens user profile', async ({
    page,
  }) => {
    await navigateTo(page, `/discussion/${hostSlug}`)

    const userLink = page.locator(`a[href="/user/${mentionUsername}"]`)
    await expect(userLink).toBeVisible()

    const topicLink = page.locator(`a[href="/topic/${topicSlug}"]`)
    await expect(topicLink).toBeVisible()

    const postLink = page.locator('a[href*="/discussion/md-ref-"]')
    await expect(postLink).toBeVisible()

    const commentLink = page.locator(`a[href="/discussion/${rootSlug}/comment/${commentId}"]`)
    await expect(commentLink).toBeVisible()

    const content = page.getByTestId('post-detail-content')
    await expect(content).toContainText('email@test.com')
    await expect(page.locator('a.md-link-user[href*="email@test.com"]')).toHaveCount(0)
    await expect(page.locator('a.md-link-topic[href*="email@test.com"]')).toHaveCount(0)
    await expect(content).toContainText('midword#topic')

    await userLink.click()
    await expect(page).toHaveURL(new RegExp(`/user/${mentionUsername}`))
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  })

  test('clicking a !post markdown link opens the referenced post', async ({ page }) => {
    await navigateTo(page, `/discussion/${hostSlug}`)

    const postLink = page.locator('a[href*="/discussion/md-ref-"]')
    await expect(postLink).toBeVisible()

    await postLink.click()
    await expect(page).toHaveURL(/\/discussion\/md-ref-/)
    await expect(page.getByTestId('post-detail-heading')).toContainText('Referenced Post')
  })

  test('clicking a !comment markdown link opens the comment permalink', async ({ page }) => {
    await navigateTo(page, `/discussion/${hostSlug}`)

    const commentLink = page.locator(`a[href="/discussion/${rootSlug}/comment/${commentId}"]`)
    await expect(commentLink).toBeVisible()

    await commentLink.click()
    await expect(page).toHaveURL(`/discussion/${rootSlug}/comment/${commentId}`)
    await expect(page.locator('main').getByTestId('comment-permalink-root-link')).toBeVisible()
    await expect(page.locator('main')).toContainText('Comment body')
  })

  test('clicking a #topic markdown link opens the topic page', async ({ page }) => {
    await navigateTo(page, `/discussion/${hostSlug}`)

    const topicLink = page.locator(`a[href="/topic/${topicSlug}"]`)
    await expect(topicLink).toBeVisible()

    await topicLink.click()
    await expect(page).toHaveURL(new RegExp(`/topic/${topicSlug}(?:/|$)`))
    await expect(page.getByRole('heading', { level: 1 })).toContainText(topicName)
  })
})
