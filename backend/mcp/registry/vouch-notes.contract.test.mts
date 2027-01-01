import { callStructuredMcpTool } from '@voucha/test-helpers/mcp-tool-contract'
import { createTestUser, insertEntityRelation } from '@voucha/test-helpers'
import { createLink, VOUCH } from '@voucha/test-helpers/api/web-search-links'
import { editUrlVouchNote } from '@services/entity-relations/url-vouch-note'
import { describe, it, expect } from 'vitest'

describe('search_web vouches', () => {
  it('keeps notes out of MCP even when the caller wrote the note', async () => {
    const user = await createTestUser()
    const { urlId, host } = await createLink()
    await insertEntityRelation(VOUCH, user.id, urlId)
    await editUrlVouchNote(user.id, urlId, 'Hidden from tools')
    const page = await callStructuredMcpTool(
      { ...user, membership_plan: null },
      'search_web',
      { scope: 'community', query: `site:${host}` },
      ['web-search:read'],
    )
    expect(page).toMatchObject({ results: [{ url: { id: urlId } }] })
    expect(JSON.stringify(page)).not.toContain('Hidden from tools')
  })
})
