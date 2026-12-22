import { navigateTo, waitForBelowFoldHydration, reloadPage } from '../../helpers/hydration.mts'
import { waitForCommentTree } from '../../helpers/comments.mts'
import { test, expect, type Page, protectPlaywrightHookTimeouts } from '../../helpers/test.mts'
import { AUTH_STATE } from '../../helpers/auth-state.mts'
import { openRadixDropdown, randomSuffix } from 'vouchington-tooling/playwright'
import {
  insertTestPost,
  setPostDeclaredLanguage,
} from '../../../backend/test-helpers/entities/posts.mts'

const TEST_USER_ID = '019f0000-0000-7000-8000-000000000000'

async function createDiscussionWithLanguage(
  page: Page,
  opts: {
    title: string
    markdown: string
    languageOption: string
  },
): Promise<void> {
  await page.getByTestId('post-form-title-input').fill(opts.title)
  await page.getByTestId('post-form-content-textarea').fill(opts.markdown)
  await page.getByTestId('post-form-advanced-toggle').click()

  const languageCombobox = page.getByRole('combobox', { name: 'Language' })
  await openRadixDropdown(languageCombobox)
  await expect(page.getByRole('listbox')).toBeVisible()
  const option = page.getByRole('option', { name: opts.languageOption, exact: true })
  await page.keyboard.type(opts.languageOption)
  await expect(option).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(languageCombobox).toContainText(opts.languageOption)

  const createPromise = page.waitForResponse(
    r => r.request().method() === 'POST' && r.url().includes('/api/v1/posts') && r.status() < 400,
  )
  await page.getByTestId('post-form-submit').click()
  await createPromise
}

test.describe('Content Language Rendering', () => {
  test.use({ storageState: AUTH_STATE })

  let arSlug = ''

  test.beforeAll(async () => {
    protectPlaywrightHookTimeouts(test.info())
    const suffix = randomSuffix()

    arSlug = `content-lang-ar-${suffix}`
    const arPostId = await insertTestPost({
      title: `Content Language AR ${suffix}`,
      slug: arSlug,
      createdById: TEST_USER_ID,
      markdown: 'هذا نص تجريبي باللغة العربية. يجب أن يُعرض من اليمين إلى اليسار مع محاذاة صحيحة.',
    })
    await setPostDeclaredLanguage(arPostId, 'ar')

    const arCommentId = await insertTestPost({
      title: '',
      slug: `content-lang-ar-comment-${suffix}`,
      createdById: TEST_USER_ID,
      markdown: 'تعليق باللغة العربية للتحقق من اتجاه النص في التعليقات.',
      postType: 'comment',
      rootId: arPostId,
      parentId: arPostId,
    })
    await setPostDeclaredLanguage(arCommentId, 'ar')
  })

  test('selecting Arabic language on post creation sets RTL lang and dir and persists after reload', async ({
    page,
  }) => {
    const suffix = randomSuffix()
    await navigateTo(page, '/discussions/create')

    await createDiscussionWithLanguage(page, {
      title: `Arabic Post ${suffix}`,
      markdown: 'هذا نص تجريبي باللغة العربية. يجب أن يُعرض من اليمين إلى اليسار مع محاذاة صحيحة.',
      languageOption: 'Arabic',
    })

    await expect(page).toHaveURL(/\/discussion\/[^/]+$/)
    const contentEl = page.getByTestId('post-detail-content').locator('[lang]')
    await expect(contentEl).toHaveAttribute('lang', 'ar')
    await expect(contentEl).toHaveAttribute('dir', 'rtl')
    expect(await contentEl.evaluate((el: Element) => getComputedStyle(el).direction)).toBe('rtl')

    await reloadPage(page)
    await waitForBelowFoldHydration(page)

    const reloadedContentEl = page.getByTestId('post-detail-content').locator('[lang]')
    await expect(reloadedContentEl).toHaveAttribute('lang', 'ar')
    await expect(reloadedContentEl).toHaveAttribute('dir', 'rtl')
  })

  test('selecting French language on post creation sets LTR and persists after reload', async ({
    page,
  }) => {
    const suffix = randomSuffix()
    await navigateTo(page, '/discussions/create')

    await createDiscussionWithLanguage(page, {
      title: `French Post ${suffix}`,
      markdown:
        "Ceci est un texte d'essai en français. Il doit s'afficher de gauche à droite avec un alignement correct.",
      languageOption: 'French',
    })

    await expect(page).toHaveURL(/\/discussion\/[^/]+$/)
    const contentEl = page.getByTestId('post-detail-content').locator('[lang]')
    await expect(contentEl).toHaveAttribute('lang', 'fr')
    await expect(contentEl).toHaveAttribute('dir', 'ltr')
    expect(await contentEl.evaluate((el: Element) => getComputedStyle(el).direction)).toBe('ltr')

    await reloadPage(page)
    await waitForBelowFoldHydration(page)

    const reloadedContentEl = page.getByTestId('post-detail-content').locator('[lang]')
    await expect(reloadedContentEl).toHaveAttribute('lang', 'fr')
    await expect(reloadedContentEl).toHaveAttribute('dir', 'ltr')
  })

  test('selecting Japanese language on post creation sets non-Latin LTR', async ({ page }) => {
    const suffix = randomSuffix()
    await navigateTo(page, '/discussions/create')

    await createDiscussionWithLanguage(page, {
      title: `Japanese Post ${suffix}`,
      markdown: 'これは日本語のテストテキストです。左から右に正しく表示される必要があります。',
      languageOption: 'Japanese',
    })

    await expect(page).toHaveURL(/\/discussion\/[^/]+$/)
    const contentEl = page.getByTestId('post-detail-content').locator('[lang]')
    await expect(contentEl).toHaveAttribute('lang', 'ja')
    await expect(contentEl).toHaveAttribute('dir', 'ltr')
    expect(await contentEl.evaluate((el: Element) => getComputedStyle(el).direction)).toBe('ltr')
  })

  test('Arabic comment thread preserves RTL rendering and accepts a reply', async ({ page }) => {
    const suffix = randomSuffix()
    await navigateTo(page, `/discussion/${arSlug}`)

    const firstComment = page.getByTestId('comment-node-content').first()
    await expect(firstComment).toBeVisible()

    const commentContentEl = firstComment.locator('[lang]').first()
    await expect(commentContentEl).toHaveAttribute('lang', 'ar')
    await expect(commentContentEl).toHaveAttribute('dir', 'rtl')

    const computedDirection = await commentContentEl.evaluate(
      (el: Element) => getComputedStyle(el).direction,
    )
    expect(computedDirection).toBe('rtl')

    const replyText = `رد تجريبي باللغة العربية ${suffix}`
    await waitForCommentTree(page.getByTestId('comment-tree'))
    await page.getByTestId('root-comment-textarea').fill(replyText)

    const replyPromise = page.waitForResponse(
      r => r.request().method() === 'POST' && r.url().includes('/api/v1/posts') && r.status() < 400,
    )
    await page.getByTestId('comment-reply-submit').click()
    await replyPromise

    await expect(
      page.getByTestId('comment-node-content').filter({ hasText: replyText }),
    ).toBeVisible()
  })
})
