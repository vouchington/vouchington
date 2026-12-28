import { describe, expect, it } from 'vitest'
import {
  createTestUser,
  insertTestCommunity,
  insertTestCommunityMember,
  softDeleteUser,
} from '@voucha/test-helpers'
import { createRequest } from '@voucha/test-helpers/api/server'
import {
  callStructuredMcpTool,
  optionArgs,
  type McpContractCaller,
} from '@voucha/test-helpers/mcp-tool-contract'
import { createUserModNote } from '../create.mts'
import { listUserModNotes } from '../get.mts'
import { parseCreateUserModNoteInput } from '../parse.mts'

const caller = (user: Awaited<ReturnType<typeof createTestUser>>): McpContractCaller => ({
  ...user,
  membership_plan: null,
})

describe('user moderator note author deletion status', () => {
  it('distinguishes named, unnamed active, and soft-deleted authors for staff and community moderators', async () => {
    const staff = await createTestUser({ administrator: true })
    const communityMod = await createTestUser({ administrator: false })
    const unnamedAuthor = await createTestUser({ noUsername: true, administrator: true })
    const deletedAuthor = await createTestUser({ administrator: true })
    const plainMember = await createTestUser()
    const target = await createTestUser()
    const community = await insertTestCommunity({ createdById: staff.id })
    const communityId = community.id
    await insertTestCommunityMember({
      communityId,
      userId: communityMod.id,
      role: 'moderator',
    })

    const namedNote = await createUserModNote(
      staff,
      parseCreateUserModNoteInput({
        targetUserId: target.id,
        communityId,
        body: 'Named author note',
      }),
    )
    const unnamedNote = await createUserModNote(
      unnamedAuthor,
      parseCreateUserModNoteInput({
        targetUserId: target.id,
        communityId,
        body: 'Unnamed author note',
      }),
    )
    const deletedNote = await createUserModNote(
      deletedAuthor,
      parseCreateUserModNoteInput({
        targetUserId: target.id,
        communityId,
        body: 'Deleted author note',
      }),
    )
    expect(namedNote.author_is_deleted).toBe(false)
    expect(unnamedNote).toMatchObject({
      author_username: null,
      author_display_name: null,
      author_is_deleted: false,
    })
    expect(deletedNote.author_is_deleted).toBe(false)

    await softDeleteUser(deletedAuthor.id)

    for (const viewer of [staff, communityMod]) {
      const listed = await listUserModNotes(viewer, target.id, { limit: 20 })
      const byId = new Map(listed.notes.map(note => [note.id, note]))
      expect(byId.get(namedNote.id)).toMatchObject({
        author_user_id: staff.id,
        author_username: staff.username,
        author_is_deleted: false,
      })
      expect(byId.get(unnamedNote.id)).toMatchObject({
        author_user_id: unnamedAuthor.id,
        author_username: null,
        author_display_name: null,
        author_is_deleted: false,
      })
      expect(byId.get(deletedNote.id)).toMatchObject({
        author_user_id: deletedAuthor.id,
        author_username: null,
        author_display_name: null,
        author_is_deleted: true,
      })
    }

    const memberReq = createRequest()
    await memberReq.authenticateAs(plainMember)
    await memberReq.get(`/api/v1/users/${target.id}/mod-notes`).expect(403)
    await memberReq.get(`/api/v1/users/${target.id}/moderation-context`).expect(403)

    const modReq = createRequest()
    await modReq.authenticateAs(communityMod)
    const modCtxRes = await modReq.get(`/api/v1/users/${target.id}/moderation-context`).expect(200)
    const ctxById = new Map(
      (modCtxRes.body.notes as Array<{ id: string; author_is_deleted: boolean | null }>).map(n => [
        n.id,
        n,
      ]),
    )
    expect(ctxById.get(unnamedNote.id)?.author_is_deleted).toBe(false)
    expect(ctxById.get(deletedNote.id)?.author_is_deleted).toBe(true)

    const mcpCreated = (await callStructuredMcpTool(
      { ...caller(communityMod), membership_plan: 'plus' },
      'add_community_moderation',
      optionArgs('create_mod_note', {
        userId: target.id,
        community_id: communityId,
        body: 'MCP community mod note',
      }),
      ['community-moderation:read', 'community-moderation:write'],
    )) as { note: string }
    expect(mcpCreated.note).toEqual(expect.stringContaining('<external-content'))
    expect(mcpCreated.note).toContain('"author_is_deleted":false')

    const mcpList = (await callStructuredMcpTool(
      caller(staff),
      'read_user_moderation',
      optionArgs('notes', { userId: target.id, limit: 20 }),
      ['moderation:read'],
    )) as { notes: Array<{ id: string; author_is_deleted: boolean | null }> }
    const mcpListById = new Map(mcpList.notes.map(n => [n.id, n]))
    expect(mcpListById.get(unnamedNote.id)?.author_is_deleted).toBe(false)
    expect(mcpListById.get(deletedNote.id)?.author_is_deleted).toBe(true)

    const mcpContext = (await callStructuredMcpTool(
      caller(staff),
      'read_user_moderation',
      optionArgs('context', { userId: target.id }),
      ['moderation:read'],
    )) as { notes: Array<{ id: string; author_is_deleted: boolean | null }> }
    const mcpContextById = new Map(mcpContext.notes.map(n => [n.id, n]))
    expect(mcpContextById.get(unnamedNote.id)?.author_is_deleted).toBe(false)
    expect(mcpContextById.get(deletedNote.id)?.author_is_deleted).toBe(true)
  })
})
