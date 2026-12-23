import type { CommunityAutomodAction } from '@voucha/types'
import {
  communityRuleQuestion,
  type CommunityRuleQuestion,
} from '@voucha/types/entities/community-moderation-classifier'

const MAX_COMMUNITY_MODERATION_RULE_CHARACTERS = 40_000

export type CommunityModerationPrompt = {
  id: string
  text: string
  question: CommunityRuleQuestion
}

/**
 * Selects a nonempty prefix fitting one provider call. Creation limits every stored prompt to
 * 10,000 characters, but a directly written oversized first rule is still attempted
 * alone instead of being silently skipped.
 */
export function selectCommunityModerationPrompts(
  rules: readonly { id: string; prompt: string; automod_action: CommunityAutomodAction }[],
): CommunityModerationPrompt[] {
  const selected: CommunityModerationPrompt[] = []
  let ruleCharacters = 0
  for (const rule of rules) {
    if (
      selected.length > 0 &&
      ruleCharacters + rule.prompt.length > MAX_COMMUNITY_MODERATION_RULE_CHARACTERS
    ) {
      break
    }
    selected.push({
      id: rule.id,
      text: rule.prompt,
      question: communityRuleQuestion(rule.automod_action),
    })
    ruleCharacters += rule.prompt.length
  }
  return selected
}
