import assert from 'node:assert/strict'
import { listLandingCardLinks } from '../../md/landing-cards.mts'

/** Expects a ranked podcast without a title and a ranked video feed with one. */
export async function checkLandingCardLinks(): Promise<void> {
  const [podcasts, channels] = await Promise.all([
    listLandingCardLinks({ kind: 'podcasts' }, key => key),
    listLandingCardLinks({ kind: 'channels' }, key => key),
  ])
  for (const links of [podcasts, channels]) {
    assert.ok(links.length > 0 && links.length <= 3)
    for (const link of links) assert.match(link, /^- \[.+\]\(https?:.+\/latest\)$/)
  }
  // A feed can have no title. Its link then uses the name of its topic.
  assert.ok(podcasts.some(link => link.startsWith('- [Native Trending Feed Topic ')))
  assert.ok(channels.some(link => link.startsWith('- [Native Trending Feed ')))
  assert.ok(!channels.some(link => podcasts.includes(link)))
}
