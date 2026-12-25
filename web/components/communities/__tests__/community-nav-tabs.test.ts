import { describe, expect, it } from 'vitest'
import { buildCommunityNavTabs } from '../community-nav-tabs'

describe('community navigation at the launch switches default', () => {
  it('links a regular member to no transparency tab', () => {
    const tabs = buildCommunityNavTabs({
      base: '/communities/community',
      visibility: 'public',
      newsEnabled: false,
      membership: { removed_at: null } as never,
      currentUserRole: 'member',
    })

    expect(tabs.map(tab => tab.name)).not.toContain('moderation-transparency')
  })
})
