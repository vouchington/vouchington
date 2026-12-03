import { expect, type Page } from '@playwright/test'
import {
  navigateTo as navigateToWithoutHydrationSignal,
  waitForBelowFoldHydration as waitForIdleProbe,
} from 'vouchington-tooling/playwright'

// The root app shell sets `data-hydrated` on <html> from an effect, which runs only after hydration
// commits. Every document load resets it, so waiting for it after a navigation or reload proves the
// new document hydrated. Pages outside the app shell (Storybook) never set it; their specs import
// navigateTo from vouchington-tooling/playwright directly.
// Upstream: vouchington-tooling's navigateTo should wait for this signal itself; until then specs
// import navigateTo, waitForBelowFoldHydration and reloadPage from here.
export async function waitForHydrated(page: Page): Promise<void> {
  await expect(page.locator('html')).toHaveAttribute('data-hydrated', 'true')
}

export async function navigateTo(
  ...args: Parameters<typeof navigateToWithoutHydrationSignal>
): Promise<void> {
  await navigateToWithoutHydrationSignal(...args)
  await waitForHydrated(args[0])
}

export async function waitForBelowFoldHydration(
  ...args: Parameters<typeof waitForIdleProbe>
): Promise<void> {
  await waitForIdleProbe(...args)
  await waitForHydrated(args[0])
}

export async function reloadPage(page: Page): Promise<void> {
  await page.reload()
  await waitForHydrated(page)
}
