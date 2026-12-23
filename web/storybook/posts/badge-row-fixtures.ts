import { expect } from 'storybook/test'
import type { Post } from '@/types/posts'
import { cardTopic } from './fixtures'

export const WIDE_PLAIN_BADGES = {
  broadcast: 'mutual_followers',
  privacy: 'private',
  staff_provenance: { created_via: 'system', oauth_client: null },
} satisfies Partial<Post>

export const LONG_TOPIC = { ...cardTopic, name: 'a'.repeat(255) }

/** The badges need more than one line, and none of them reaches past the row. */
export async function expectBadgesInsideRow(canvasElement: HTMLElement, firstBadgeId: string) {
  const first = canvasElement.querySelector<HTMLElement>(`[data-pw='${firstBadgeId}']`)
  const row = first?.parentElement
  if (!first || !row) throw new Error(`No badge row holds ${firstBadgeId}`)
  await expect(row.clientHeight).toBeGreaterThan(first.offsetHeight * 1.5)
  await expect(row.scrollWidth).toBeLessThanOrEqual(row.clientWidth)
}
