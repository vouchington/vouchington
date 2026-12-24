import { describe, expect, it } from 'vitest'
import { getCommunityPromptDryRunConfiguration } from '@services/community-agent-prompts'
import type { CommunityAutomodAction } from '@voucha/types'
import { communityRuleQuestion } from '@voucha/types/entities/community-moderation-classifier'
import { buildCommunityModerationBindings } from './classifier-run-bindings.mts'

const BREAKS = `Does the content above clearly break this community rule? Answer yes only when the rule plainly applies to the content, not when it merely touches a related topic.\n\nCommunity rule: Posts about gardening`
const FITS = `Does the content above clearly fit this community rule's description? Answer yes only when the description plainly applies to the content, not when it merely touches a related topic.\n\nCommunity rule: Posts about gardening`

describe('the question a community rule is asked', () => {
  it.each<[CommunityAutomodAction, string]>([
    ['record_only', BREAKS],
    ['approve', FITS],
    ['hold', BREAKS],
    ['unpublish', BREAKS],
  ])('asks a %s rule its own question over the seeded classifier', async (action, question) => {
    const { questionTemplate } = await getCommunityPromptDryRunConfiguration()

    const [binding] = await buildCommunityModerationBindings(questionTemplate, [
      { id: 'rule', text: 'Posts about gardening', question: communityRuleQuestion(action) },
    ])

    expect(binding?.question).toBe(question)
  })
})
