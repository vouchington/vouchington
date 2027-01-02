import { describe, expect, it, onTestFinished } from 'vitest'
import { communityApplicationLimitsConfig } from '@services/communities/applications/question-limits'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import {
  createTestUser,
  insertTestCommunity,
  insertTestCommunityApplication,
  insertTestCommunityMember,
} from '@voucha/test-helpers'
import { createTestPlusMcpCaller } from '@voucha/test-helpers/mcp-plus-caller'
import {
  callMcpToolForOutcome,
  callRejectedMcpTool,
  callStructuredMcpTool,
  optionArgs,
} from '@voucha/test-helpers/mcp-tool-contract'
import { getApplicationQuestions, getApplicationForm } from '@services/communities'
import { createRequest } from '@voucha/test-helpers/api/server'

const scopes = ['community-moderation:read', 'community-moderation:write'] as const
const readScopes = ['community-moderation:read'] as const

async function fixture() {
  const owner = await createTestPlusMcpCaller()
  const moderator = await createTestPlusMcpCaller()
  const applicant = await createTestUser()
  const community = await insertTestCommunity({ createdById: owner.id, visibility: 'private' })
  await insertTestCommunityMember({ communityId: community.id, userId: owner.id, role: 'owner' })
  await insertTestCommunityMember({
    communityId: community.id,
    userId: moderator.id,
    role: 'moderator',
  })
  return { owner, moderator, applicant, community }
}

describe('community moderation MCP application updates — real PostgreSQL and Valkey', () => {
  it('lets only the owner set application questions and returns the stored shape', async () => {
    const { owner, moderator, community } = await fixture()
    const question = `Why join ${crypto.randomUUID().slice(0, 8)}?`
    const { revision } = await callStructuredMcpTool(
      owner,
      'read_community_moderation',
      optionArgs('read_application_questions', { community: community.slug }),
      readScopes,
    )
    const args = optionArgs('set_application_questions', {
      expected_revision: revision,
      community: community.slug,
      questions: [{ question, field_type: 'long_text', is_required: true }],
    })
    expect(
      await callRejectedMcpTool(moderator, 'update_community_moderation', args, scopes),
    ).toContain('Forbidden')
    const result = await callStructuredMcpTool(owner, 'update_community_moderation', args, scopes)
    expect(result.questions).toEqual([
      expect.objectContaining({
        question: expect.stringContaining(question),
        field_type: 'long_text',
      }),
    ])
    expect(await getApplicationQuestions(community.id)).toEqual([
      expect.objectContaining({ question }),
    ])
  })

  it.each([false, true])(
    'serializes REST replacement and MCP clear from one revision, populated=%s',
    async populated => {
      const { owner, community } = await fixture()
      const request = createRequest()
      await request.authenticateAs(owner)
      const path = `/api/v1/communities/${community.id}/application-questions`
      const questions = [
        { question: 'Choose', field_type: 'single_select', options: ['One', 'Two'] },
      ]
      const initial = await request.get(path).expect(200)
      const start = populated
        ? await request
            .put(path)
            .send({ expected_revision: initial.body.revision, questions })
            .expect(200)
        : initial
      const expected_revision = start.body.revision
      const args = optionArgs('set_application_questions', {
        community: community.id,
        expected_revision,
        questions: [],
      })
      const [rest, mcp] = await Promise.all([
        request.put(path).send({ expected_revision, questions }),
        callMcpToolForOutcome(owner, 'update_community_moderation', args, scopes),
      ])
      const fresh = await request.get(path).expect(200)
      expect(fresh.body.revision).not.toBe(expected_revision)
      const block = mcp.content[0]
      if (block?.type !== 'text') throw new Error('Expected MCP text')
      const restWon = rest.status === 200
      expect(rest.status).toBe(mcp.isError ? 200 : 409)
      const failure = restWon
        ? JSON.parse(block.text).error
        : { status: rest.status, code: rest.body.code }
      expect(failure).toMatchObject({
        status: 409,
        code: 'COMMUNITY_APPLICATION_QUESTIONS_CHANGED',
      })
      expect(fresh.body).toEqual(restWon ? rest.body : mcp.structuredContent)
      expect(fresh.body.questions).toMatchObject(restWon ? questions : [])
      const stale = await callRejectedMcpTool(owner, 'update_community_moderation', args, scopes)
      expect(JSON.parse(stale)).toMatchObject({
        error: { status: 409, code: 'COMMUNITY_APPLICATION_QUESTIONS_CHANGED' },
      })
      expect((await request.get(path).expect(200)).body).toEqual(fresh.body)
      const cleared = await request
        .put(path)
        .send({ expected_revision: fresh.body.revision, questions: [] })
        .expect(200)
      expect(cleared.body.questions).toEqual([])
      expect(cleared.body.revision).not.toBe(initial.body.revision)
      await request
        .put(path)
        .send({ expected_revision: initial.body.revision, questions })
        .expect(409)
    },
  )

  it('rejects missing and malformed revisions even when clearing', async () => {
    const { owner, community } = await fixture()
    const request = createRequest()
    await request.authenticateAs(owner)
    const path = `/api/v1/communities/${community.id}/application-questions`
    const before = await getApplicationForm(community.id)
    for (const body of [{ questions: [] }, { questions: [], expected_revision: 'invalid' }]) {
      await request.put(path).send(body).expect(422)
      const rejection = await callRejectedMcpTool(
        owner,
        'update_community_moderation',
        optionArgs('set_application_questions', { community: community.id, ...body }),
        scopes,
      )
      expect(rejection).toBeTruthy()
    }
    expect(await getApplicationForm(community.id)).toEqual(before)
  })

  it.each([
    {
      field: 'questions_per_community',
      code: 'COMMUNITY_APPLICATION_QUESTION_LIMIT_REACHED',
      questions: [
        { question: 'One?', field_type: 'short_text' },
        { question: 'Two?', field_type: 'short_text' },
      ],
    },
    {
      field: 'options_per_question',
      code: 'COMMUNITY_APPLICATION_QUESTION_OPTION_LIMIT_REACHED',
      questions: [{ question: 'Pick', field_type: 'single_select', options: ['a', 'b'] }],
    },
  ])('rejects one past the $field cap with $code', async ({ field, code, questions }) => {
    onTestFinished(
      overrideDynamicConfigFieldsForTest(communityApplicationLimitsConfig, { [field]: 1 }),
    )
    const { owner, community } = await fixture()
    const text = await callRejectedMcpTool(
      owner,
      'update_community_moderation',
      optionArgs('set_application_questions', {
        community: community.slug,
        expected_revision: (await getApplicationForm(community.id)).revision,
        questions,
      }),
      scopes,
    )
    expect(JSON.parse(text)).toMatchObject({ error: { status: 409, code } })
    expect(await getApplicationQuestions(community.id)).toEqual([])
  })

  it('reviews a private-community application and exposes the result through the guarded list', async () => {
    const { moderator, applicant, community } = await fixture()
    const application = await insertTestCommunityApplication({
      communityId: community.id,
      userId: applicant.id,
      message: 'I would like to join.',
    })
    const before = await callStructuredMcpTool(
      moderator,
      'read_community_moderation',
      optionArgs('list_applications', { community: community.id, status: 'pending' }),
      readScopes,
    )
    expect(before.results).toEqual([expect.objectContaining({ id: application.id })])
    expect(before.community_application_summaries).toMatchObject({
      [application.id]: {
        status: 'pending',
        answer_count: 0,
        message_preview: expect.stringContaining('I would like to join.'),
      },
    })
    const request = createRequest()
    await request.authenticateAs(moderator)
    const rest = await request
      .get(`/api/v1/communities/${community.slug}/applications?status=pending`)
      .expect(200)
    const mcpUsers = before.users as Record<string, { id: string; username?: string | null }>
    expect(Object.keys(mcpUsers)).toEqual(Object.keys(rest.body.users))
    expect(mcpUsers[applicant.id]).toMatchObject({
      id: rest.body.users[applicant.id].id,
      username: expect.any(String),
    })
    const detail = await callStructuredMcpTool(
      moderator,
      'read_community_moderation',
      optionArgs('read_application', { community: community.slug, id: application.id }),
      readScopes,
    )
    const restDetail = await request
      .get(`/api/v1/communities/${community.slug}/applications/${application.id}`)
      .expect(200)
    expect(detail.community_application).toMatchObject({
      id: application.id,
      user_id: applicant.id,
      community_id: community.id,
    })
    expect(restDetail.body.community_application.id).toBe(application.id)
    const other = await insertTestCommunity({
      createdById: moderator.id,
      visibility: 'private',
    })
    await insertTestCommunityMember({
      communityId: other.id,
      userId: moderator.id,
      role: 'owner',
    })
    expect(
      await callRejectedMcpTool(
        moderator,
        'read_community_moderation',
        optionArgs('read_application', { community: other.slug, id: application.id }),
        readScopes,
      ),
    ).toContain('Application not found')
    await request
      .get(`/api/v1/communities/${other.slug}/applications/${application.id}`)
      .expect(404)
    expect(
      await callStructuredMcpTool(
        moderator,
        'update_community_moderation',
        optionArgs('review_application', {
          community: community.slug,
          id: application.id,
          status: 'approved',
        }),
        scopes,
      ),
    ).toEqual({ success: true })
    const after = await callStructuredMcpTool(
      moderator,
      'read_community_moderation',
      optionArgs('list_applications', { community: community.id, status: 'approved' }),
      readScopes,
    )
    expect(after.results).toEqual([expect.objectContaining({ id: application.id })])
  })
})
