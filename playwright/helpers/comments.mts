import { expect, type Page } from '@playwright/test'

/**
 * The comments stream in and hydrate after the page shell, so a click right after navigateTo can
 * land on server HTML with no handler and be lost. The thread marks itself once it is interactive.
 */
export async function waitForCommentTree(page: Page): Promise<void> {
  await expect(page.getByTestId('comment-tree')).toHaveAttribute('data-hydrated', 'true')
}
