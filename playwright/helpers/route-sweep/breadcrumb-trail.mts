import { expect, type Page } from '@playwright/test'
import { isRoutePath } from './route-path.mts'

/** Pages without a breadcrumb trail. Every other page must show one. */
export const PAGES_WITHOUT_BREADCRUMBS: Readonly<Record<string, string>> = {
  '/': 'the home page, where every trail starts',
  '/auth/callback/apple': 'sign-in step that leads to another page',
  '/auth/callback/broker': 'sign-in step that leads to another page',
  '/auth/callback/github': 'sign-in step that leads to another page',
  '/auth/callback/linkedin': 'sign-in step that leads to another page',
  '/auth/callback/microsoft': 'sign-in step that leads to another page',
  '/auth/callback/x': 'sign-in step that leads to another page',
  '/email/unsubscribe': 'opened from an email, outside the site sections',
  '/healthz': 'health check, not a page for visitors',
  '/landing/[idOrUsername]': "a member's own public page, outside the site sections",
  '/landing/[idOrUsername]/[slug]': "a member's own public page, outside the site sections",
  '/login': 'sign-in form, outside the site sections',
  '/notification-redirect': 'leads to another page',
  '/oauth/consent': 'permission prompt for another app',
  '/offline': 'shown in place of any page without a connection',
  '/plans': 'marketing page, see docs/requirements/seo/SEO.md',
  '/session-renewal': 'leads to another page',
  '/test-markdown-html': 'test page, not for visitors',
}

/** Whether the page at this route pattern, or the page it redirected to, has no trail by design. */
export function hasNoBreadcrumbs(pattern: string, landedPathname: string): boolean {
  return (
    pattern in PAGES_WITHOUT_BREADCRUMBS ||
    Object.keys(PAGES_WITHOUT_BREADCRUMBS).some(exempt => isRoutePath(landedPathname, exempt))
  )
}

/** One trail that links to at least one page above, and ends at the page being viewed. */
export async function assertBreadcrumbTrail(
  page: Page,
  { pattern, label }: { pattern: string; label: string },
): Promise<void> {
  if (hasNoBreadcrumbs(pattern, new URL(page.url()).pathname)) return
  const trail = page.getByTestId('breadcrumb-nav')
  await expect(
    trail,
    `${label}: expected one breadcrumb trail. Render PathBreadcrumbs, or give a reason in PAGES_WITHOUT_BREADCRUMBS`,
  ).toHaveCount(1)
  await expect(trail, `${label}: the breadcrumb trail is hidden`).toBeVisible()
  await expect(
    trail.getByRole('link').first(),
    `${label}: the breadcrumb trail links to no page above this one`,
  ).toBeVisible()
  await expect(
    trail.getByRole('listitem').last().getByRole('link'),
    `${label}: the breadcrumb trail does not end at the current page`,
  ).toHaveCount(0)
}
