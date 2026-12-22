import { expect, test, protectPlaywrightHookTimeouts, type Page } from '../../helpers/test.mts'
import { navigateTo } from '../../helpers/hydration.mts'
import { loginAsUser } from '../../helpers/auth.mts'
import { randomSuffix, requireTestValue } from 'vouchington-tooling/playwright'
import {
  createTestUser,
  insertTestCommunity,
  insertTestPost,
  insertTestTopic,
  setUserMarkdown,
} from '../../../backend/test-helpers/index.mts'
import { insertContentProvenanceOAuthClient } from '../../../backend/test-helpers/data-stores/psql/content-provenance.mts'
import {
  renameTestOAuthClient,
  setTestOAuthClientVerified,
} from '../../../backend/test-helpers/entities/oauth-client-management.mts'
import { USERNAME_MAX_LENGTH } from '../../../ts-shared/utils/validation-core.mts'

import { createTranslator } from '../../../ts-shared/ui-messages/index.mts'
import { catalogTreeForLocale } from '../../../ts-shared/ui-messages/load-catalog-json.mts'

const es = createTranslator('es', catalogTreeForLocale('es'))
// Keep one immutable seed for all routes in each repetition.
test.describe.configure({ mode: 'default' })
test.use({ locale: 'es' })

async function seed() {
  const suffix = randomSuffix()
  const username = suffix.padStart(USERNAME_MAX_LENGTH, 'w')
  const user = requireTestValue(await createTestUser({ username }), 'Missing author')
  const community = suffix.padStart(100, 'W')
  const topic = suffix.padStart(255, 'W')
  const slug = `wide-${suffix}`
  const appName = suffix.padStart(120, 'W') // The longest name validateClientName accepts.
  const oauthClientId = await insertContentProvenanceOAuthClient()
  await renameTestOAuthClient(oauthClientId, appName)
  await setTestOAuthClientVerified(oauthClientId, user.id)
  await insertTestCommunity({
    name: community,
    slug,
    createdById: user.id,
    provenance: { createdVia: 'mcp', oauthClientId },
  })
  await insertTestTopic({ name: topic, slug, createdById: user.id })
  const table = (label: string) =>
    `| ${label} | Value |\n| --- | --- |\n| Row | ${'W'.repeat(180)} |`
  await setUserMarkdown(user.id, table('Biography'))
  const title = `Wide ${suffix}`
  const rootId = await insertTestPost({
    title,
    slug,
    createdById: user.id,
    markdown: table('Body'),
    postType: 'discussion',
  })
  await insertTestPost({
    title: '',
    slug: `reply-${suffix}`,
    createdById: user.id,
    markdown: table('Reply'),
    postType: 'comment',
    rootId,
    parentId: rootId,
  })
  return { username, userId: user.id, community, topic, slug, title, appName }
}

// Shrink only. Pin the full English title so a translation forces removal of its exception.
// Only metadata is exempt. Headings and navigation must still be Spanish.
const englishTitles = {
  '/': 'The Social Trust Network', // Landing metadata hardcodes the English tagline.
  '/login': 'Sign in or create account | Voucha', // Login uses a static no-index title.
  '/news': 'News | Voucha', // News metadata predates the localized browse header.
  '/plans': 'Plans | Voucha', // Pricing metadata uses a literal plan directory title.
  '/communities': 'Communities | Voucha', // Directory metadata uses the English section name.
  '/my/privacy': 'Privacy Settings', // Settings metadata hardcodes the English page name.
  '/my/notification-settings': 'Notification Settings', // Both metadata and heading are English literals.
  '/messages': 'Messages', // The messages shell supplies an English no-index title.
  '/topic': ' Posts | Voucha', // Topic metadata appends the English tab name.
} as const

let data: Awaited<ReturnType<typeof seed>>

test.beforeAll(async () => {
  protectPlaywrightHookTimeouts(test.info())
  expect(Object.keys(englishTitles).length).toBeLessThanOrEqual(9)
  data = await seed()
})

async function assertPage(
  page: Page,
  path: string,
  title: string,
  checkContent: () => Promise<void>,
) {
  await page.setViewportSize({ width: 1440, height: 900 })
  // Each URL is an independent rendering check, including the seeded detail pages.
  await navigateTo(page, path)
  await expect(page.locator('html')).toHaveAttribute('lang', 'es')
  await expect(page).toHaveTitle(title)
  await checkContent()
  for (const width of [1440, 390]) {
    if (width === 390) await page.setViewportSize({ width, height: 844 })
    const scrollWidth = await page.evaluate(async () => {
      await document.fonts.ready
      await new Promise<void>(resolve => {
        requestAnimationFrame(() => resolve())
      })
      return document.documentElement.scrollWidth
    })
    expect.soft(scrollWidth, `${path} at ${width}px`).toBeLessThanOrEqual(width)
  }
}

const headings = {
  '/': 'extracted.app.page.theSocialTrustNetwork_998258fc',
  '/login': 'extracted.login.page.signInOrCreateAccount_c29dcc85',
  '/news': 'extracted.shared.browsePageHeader.news_69752f23',
  '/plans': 'extracted.plans.page.plans_dfe8b2f0',
  '/communities': 'extracted.intents.productSocial.communities_c864f329',
  '/my/privacy': 'extracted.intents.productSettings.privacy_54a57c31',
  '/messages': 'extracted.messages.page.messages_04d7b483',
} as const

async function assertSection(page: Page, path: keyof typeof headings) {
  if (path.startsWith('/my/') || path === '/messages') await loginAsUser(page, data.userId)
  await assertPage(page, path, englishTitles[path], async () => {
    const name = es(headings[path])
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(name)
    if (path === '/login')
      await expect(page.getByTestId('localization-smoke-login-page')).toContainText(
        es('shared.login.subtitle'),
      )
    if (path === '/news' || path === '/communities')
      await expect(page.getByTestId('breadcrumb-nav')).toContainText(name)
  })
}

for (const path of Object.keys(headings) as (keyof typeof headings)[]) {
  test(path, async ({ page }) => {
    await assertSection(page, path)
  })
}

test('/my/notification-settings', async ({ page }) => {
  await loginAsUser(page, data.userId)
  const path = '/my/notification-settings'
  await assertPage(page, path, englishTitles[path], async () => {
    await expect(page.getByTestId('settings-nav-preferences-tab')).toHaveText(
      es('extracted.my.settingsRoutes.preferences_66962f72'),
    )
  })
})

test('/posts', async ({ page }) => {
  const title = es('extracted.lib.routeConfigs.allPosts_0fae3f21')
  await assertPage(page, '/posts', `${title} | Voucha`, async () => {
    await expect(page.getByTestId('breadcrumb-nav')).toContainText(title)
  })
})

test('discussion and comment', async ({ page }) => {
  await assertPage(page, `/discussion/${data.slug}`, `${data.title} | Voucha`, async () => {
    await expect(page.getByTestId('breadcrumb-nav')).toContainText(
      es('extracted.intents.productPosts.discussions_60157cfc'),
    )
    await expect(page.getByTestId('post-detail-type-badge-discussion')).toHaveText(
      es('shared.postType.discussion'),
    )
    await expect(page.getByTestId('post-detail-byline-link')).toContainText(data.username)
    for (const label of ['Body', 'Reply'])
      await expect(page.getByRole('table').filter({ hasText: label })).toBeVisible()
  })
})

test('topic', async ({ page }) => {
  await assertPage(
    page,
    `/topic/${data.slug}/posts`,
    data.topic + englishTitles['/topic'],
    async () => {
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(data.topic)
      await expect(page.getByTestId('breadcrumb-nav')).toContainText(
        es('extracted.commandSearch.resultGroups.topics_e22820fc'),
      )
    },
  )
})

// Search for the seeded card: the open directory only shows whatever other specs left on page one.
test('community search', async ({ page }) => {
  const path = `/communities?q=${encodeURIComponent(data.community)}`
  await assertPage(page, path, englishTitles['/communities'], async () => {
    const card = page
      .getByTestId('community-card')
      .filter({ has: page.getByTestId(`community-card-link-${data.slug}`) })
    await expect(card.getByTestId('community-provenance-badge')).toContainText(data.appName)
  })
})

test('community', async ({ page }) => {
  await assertPage(page, `/communities/${data.slug}`, `${data.community} | Voucha`, async () => {
    const header = page.getByTestId('community-header')
    await expect(header.getByTestId('community-provenance-badge')).toContainText(data.appName)
    await expect(page.getByTestId('community-header-name')).toHaveText(data.community)
    await expect(page.getByTestId('breadcrumb-nav')).toContainText(es(headings['/communities']))
  })
})

async function assertProfileNavigation(page: Page) {
  await expect(page.getByTestId('breadcrumb-nav')).toContainText(es('nav.home'))
}

test('profile', async ({ page }) => {
  await assertPage(page, `/user/${data.username}`, `${data.username} | Voucha`, async () => {
    await assertProfileNavigation(page)
    await expect(page.getByRole('table').filter({ hasText: 'Biography' })).toBeVisible()
  })
})

test('profile posts', async ({ page }) => {
  const title = es('shared.user.pageTitle.posts', { name: data.username })
  await assertPage(page, `/user/${data.username}/posts`, `${title} | Voucha`, async () => {
    await assertProfileNavigation(page)
    await expect(page.getByTestId('post-card-type-badge-discussion')).toHaveText(
      es('shared.postType.discussion'),
    )
  })
})
