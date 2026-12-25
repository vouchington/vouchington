import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { fetchStructuredDecisionProvider } from '@modules/structured-decisions/transport'
import { spendCapConfig } from '@services/ai-usage'
import { approvePublication } from '@services/communities/publications/moderate'
import {
  deleteCommunityAgentPrompt,
  updateCommunityAgentPrompt,
} from '@services/community-agent-prompts'
import { removeCommentAsAgent } from '@services/posts/agent-moderate'
import {
  createTestUser,
  getTestPostReviewVersion,
  insertTestCommunityMember,
  insertTestPost,
} from '@voucha/test-helpers'
import { createRequest } from '@voucha/test-helpers/api/server'
import {
  createPublishedPost,
  readModlog,
} from '@voucha/test-helpers/api/v1/communities/modlog-history-test-support'
import { classifierRunJobFor } from '@voucha/test-helpers/classifier-run-worker'
import {
  COMMUNITY_MODERATION_CLASSIFIER_SLUG as SLUG,
  createCommunityModerationFixture,
  reserveCommunityModerationFixtureRun,
  reviseCommunityModerationFixturePost,
  type CommunityModerationFixture,
} from '@voucha/test-helpers/data-stores/psql/classifier-runs/community-moderation-fixture'
import { answerCommunityQuestions } from '@voucha/test-helpers/data-stores/psql/classifier-runs/community-moderation-provider'
import { reserveWaitingCommunityModerationRun } from '@voucha/test-helpers/data-stores/psql/classifier-runs/community-moderation-waiting'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { createTestPlusMcpCaller } from '@voucha/test-helpers/mcp-plus-caller'
import {
  callStructuredMcpTool,
  expectMcpToolFunctionThrows,
  optionArgs,
} from '@voucha/test-helpers/mcp-tool-contract'
import { toClassifierRunJobData } from '../../../workers/ai-agents/processors/classifier-run-handler.mts'
import { processClassifierRun } from '../../../workers/ai-agents/processors/process-classifier-run.mts'

vi.mock<typeof import('@modules/structured-decisions/transport')>(
  import('@modules/structured-decisions/transport'),
  async original => ({
    ...(await original()),
    fetchStructuredDecisionProvider: vi.fn<typeof fetchStructuredDecisionProvider>(),
  }),
)

const provider = vi.mocked(fetchStructuredDecisionProvider)
type Rule = CommunityModerationFixture['prompts'][number]

/** One classifier run over the post's current text, in which only `rule` matches. */
async function runMatching(
  rule: Rule,
  run: Awaited<ReturnType<typeof reserveCommunityModerationFixtureRun>>,
) {
  provider.mockImplementation(async (_url, init) =>
    answerCommunityQuestions(init, { flagged: new Set([rule.id]) }),
  )
  await processClassifierRun(classifierRunJobFor(toClassifierRunJobData(SLUG, run)))
}

/** A waiting post under one approving, one holding and one removing rule. */
async function waitingPostUnderThreeRules() {
  const fixture = await createCommunityModerationFixture({
    ruleTexts: ['Questions about gardening.', 'No adverts.', 'No spoilers.'],
    waiting: true,
  })
  const [approves, holds, removes] = fixture.prompts as [Rule, Rule, Rule]
  await Promise.all(
    [[approves, 'approve'] as const, [holds, 'hold'] as const, [removes, 'unpublish'] as const].map(
      ([rule, automod_action]) =>
        updateCommunityAgentPrompt(fixture.creator, rule, { automod_action }),
    ),
  )
  return { fixture, approves, holds, removes }
}

/** The post's history entries oldest first, each with the rule wording it names. */
async function readEntries(fixture: CommunityModerationFixture) {
  const request = createRequest()
  await request.authenticateAs(fixture.creator)
  const { body } = await request
    .get(`/api/v1/communities/${fixture.community.slug}/modlog`)
    .expect(200)
  const actions = body.moderator_actions as Record<
    string,
    { action_type: string; post_id: string | null }
  >
  return Object.entries(actions)
    .filter(([, action]) => action.post_id === fixture.postId)
    .toSorted(([left], [right]) => left.localeCompare(right))
    .map(([id, action]) => [action.action_type, body.automod_rules[id]?.rule_text ?? null])
}

describe('the rule named by each automod entry of moderation history', () => {
  let restoreSpendCap: (() => void) | undefined
  beforeAll(async () => {
    await spendCapConfig.waitForInitialization()
    restoreSpendCap = overrideDynamicConfigFieldsForTest(spendCapConfig, { enabled: false })
  })
  beforeEach(() => {
    vi.stubEnv('GEMINI_API_KEY', 'test-provider-key')
  })
  afterEach(() => {
    vi.unstubAllEnvs()
    provider.mockReset()
  })
  afterAll(() => restoreSpendCap?.())

  it('keeps each entry its own rule after the rules are reworded and deleted', async () => {
    const { fixture, approves, holds, removes } = await waitingPostUnderThreeRules()
    const { creator, community, postId, subject } = fixture
    await runMatching(approves, await reserveWaitingCommunityModerationRun(fixture))
    let inputSha256 = await reviseCommunityModerationFixturePost(fixture, 'Now with an advert.')
    await runMatching(holds, await reserveCommunityModerationFixtureRun({ subject, inputSha256 }))
    await approvePublication(creator, community.id, postId, {
      reviewVersion: await getTestPostReviewVersion(postId),
    })
    inputSha256 = await reviseCommunityModerationFixturePost(fixture, 'Now with a spoiler.')
    await runMatching(removes, await reserveCommunityModerationFixtureRun({ subject, inputSha256 }))

    const expected = [
      ['approve', 'Questions about gardening.'],
      ['hold', 'No adverts.'],
      ['approve', null],
      ['remove', 'No spoilers.'],
    ]
    expect(await readEntries(fixture)).toEqual(expected)

    await updateCommunityAgentPrompt(creator, approves, { prompt: 'Questions about cooking.' })
    await updateCommunityAgentPrompt(creator, holds, { prompt: 'No jokes.' })
    await deleteCommunityAgentPrompt(creator, removes)

    expect(await readEntries(fixture)).toEqual(expected)
  })

  it('names the rule that removed a post still waiting for approval', async () => {
    const { fixture, removes } = await waitingPostUnderThreeRules()

    await runMatching(removes, await reserveWaitingCommunityModerationRun(fixture))

    expect(await readEntries(fixture)).toEqual([['remove', 'No spoilers.']])
  })
})

describe('who receives the rule wording', () => {
  async function removedByRule() {
    const { fixture, removes } = await waitingPostUnderThreeRules()
    await runMatching(removes, await reserveWaitingCommunityModerationRun(fixture))
    return fixture
  }
  beforeAll(async () => {
    await spendCapConfig.waitForInitialization()
  })
  let restoreSpendCap: (() => void) | undefined
  beforeEach(() => {
    restoreSpendCap = overrideDynamicConfigFieldsForTest(spendCapConfig, { enabled: false })
    vi.stubEnv('GEMINI_API_KEY', 'test-provider-key')
  })
  afterEach(() => {
    restoreSpendCap?.()
    vi.unstubAllEnvs()
    provider.mockReset()
  })

  it('refuses the post author and a regular member over REST and MCP', async () => {
    const fixture = await removedByRule()
    const member = await createTestUser()
    await insertTestCommunityMember({
      communityId: fixture.community.id,
      userId: member.id,
      role: 'member',
    })

    for (const viewer of [fixture.author, member]) {
      const request = createRequest()
      await request.authenticateAs(viewer)
      const { text } = await request
        .get(`/api/v1/communities/${fixture.community.slug}/modlog`)
        .expect(403)
      expect(text).not.toContain('No spoilers.')

      await expectMcpToolFunctionThrows(
        { ...viewer, membership_plan: 'plus' },
        'read_community_moderation',
        optionArgs('read_modlog', { community: fixture.community.slug }),
        { status: 403 },
      )
    }
  })

  it('leaves the wording out of the platform admin history over REST and MCP', async () => {
    const fixture = await removedByRule()
    const admin = await createTestUser({ administrator: true })
    const request = createRequest()
    await request.authenticateAs(admin)

    const { body, text } = await request
      .get(`/api/v1/admin/modlog?community_id=${fixture.community.id}`)
      .expect(200)
    expect(Object.keys(body.moderator_actions)).toHaveLength(1)
    expect(text).not.toContain('No spoilers.')

    const result = await callStructuredMcpTool(
      { ...admin, membership_plan: null },
      'search_moderator_actions',
      { community_id: fixture.community.id },
      ['moderation:read'],
    )
    expect(result.results).toHaveLength(1)
    expect(JSON.stringify(result)).not.toContain('No spoilers.')
  })

  it('marks the wording as outside text for a community moderator over MCP', async () => {
    const fixture = await removedByRule()
    const moderator = await createTestPlusMcpCaller()
    await insertTestCommunityMember({
      communityId: fixture.community.id,
      userId: moderator.id,
      role: 'moderator',
    })

    const result = await callStructuredMcpTool(
      { ...moderator, membership_plan: null },
      'read_community_moderation',
      optionArgs('read_modlog', { community: fixture.community.slug }),
      ['community-moderation:read'],
    )

    const [rule] = Object.values(result.automod_rules as Record<string, { rule_text: string }>)
    expect(rule!.rule_text).toContain('<external-content ')
    expect(rule!.rule_text).toContain('No spoilers.')
  })
})

describe('automod entries without a community rule', () => {
  it('shows no rule line for a platform agent removal', async () => {
    const post = await createPublishedPost()
    const commentId = await insertTestPost({
      postType: 'comment',
      parentId: post.postId,
      rootId: post.postId,
      communityId: post.community.id,
      createdById: post.author.id,
      title: '',
      slug: `modlog-rule-comment-${post.postId}`,
      markdown: 'A comment.',
    })
    await expect(removeCommentAsAgent(commentId)).resolves.toBe('removed')

    const body = await readModlog(post)
    expect(Object.values(body.moderator_actions).map(action => action.post_id)).toEqual([commentId])
    expect(body.automod_rules).toEqual({})
  })
})
