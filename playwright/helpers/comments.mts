import { expect, type Locator } from '@playwright/test'

/**
 * The comments stream in and hydrate after the page shell, so a click right after navigateTo can
 * land on server HTML with no handler and be lost. The thread marks itself once it is interactive.
 */
export async function waitForCommentTree(commentTree: Locator): Promise<void> {
  await expect(commentTree).toHaveAttribute('data-hydrated', 'true')
}
