import { createRequest } from '@voucha/test-helpers/api/server'
import { runWithCredentialRequestContext } from '@modules/request-client-info'
import { getRegisteredToolByName } from '@voucha/mcp/registry/index'
import { callStructuredMcpTool } from '@voucha/test-helpers/mcp-tool-contract'
import { createTestUser, insertEntityRelation } from '@voucha/test-helpers'
import { readReportPageWith } from '@voucha/test-helpers/report-pages'
import { createLink, createPair, VOUCH } from '@voucha/test-helpers/api/web-search-links'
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

describe('staff reports in MCP', () => {
  it('omits the snapshot from report detail and both list layouts', async () => {
    const { viewer, friend } = await createPair()
    const { urlId } = await createLink()
    await insertEntityRelation(VOUCH, friend.id, urlId)
    await editUrlVouchNote(friend.id, urlId, 'Web only snapshot')
    const reader = createRequest()
    await reader.authenticateAs(viewer)
    const page = await reader.get(`/api/v1/users/${friend.id}/vouched-links`).expect(200)
    const vouchNoteId = page.body.results[0].note_id
    const response = await reader
      .post('/api/v1/reports')
      .send({
        entityType: 'user',
        entityId: friend.id,
        reason: 'spam',
        vouchNoteId,
      })
      .expect(201)
    const id = response.body.report.id
    const admin = await createTestUser({ administrator: true })
    const origin = {
      interface: 'mcp' as const,
      credential: 'api_key' as const,
      client: null,
      oauthClientId: null,
    }
    const callAsAdmin = (name: string, args: Record<string, unknown>) =>
      runWithCredentialRequestContext(origin, () =>
        getRegisteredToolByName(name)!.function(admin)(args),
      )
    const readList = (args: Record<string, unknown>) =>
      readReportPageWith(
        id,
        async after =>
          (await callAsAdmin('list_moderation_reports', {
            ...args,
            sort: 'created_at_desc',
            ...(after && { after }),
          })) as Awaited<ReturnType<typeof readReportPageWith>>,
      )
    for (const result of [
      await callAsAdmin('read_moderation_report', { id }),
      await readList({}),
      await readList({ cluster: 'entity' }),
    ]) {
      expect(JSON.stringify(result)).toContain(id)
      expect(JSON.stringify(result)).not.toContain('Web only snapshot')
    }
  })
})
