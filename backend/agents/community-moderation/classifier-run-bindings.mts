import { renderClassifierCandidateQuestion } from '@agents/classifiers/safe-content'
import type { NoulClassifierBinding } from '@agents/classifiers/types'
import {
  communityRuleQuestionTemplate,
  type CommunityRuleQuestion,
} from '@voucha/types/entities/community-moderation-classifier'

/**
 * One yes/no question per community moderation prompt, in the order given, keyed by the prompt
 * id. The moderator's rule is the question's candidate text, sanitized as untrusted input before
 * it is substituted into the template for the question that rule's action asks.
 */
export async function buildCommunityModerationBindings(
  breaksTemplate: string,
  prompts: readonly { id: string; text: string; question: CommunityRuleQuestion }[],
): Promise<NoulClassifierBinding[]> {
  return Promise.all(
    prompts.map(async prompt => ({
      type: 'noul' as const,
      questionId: prompt.id,
      question: await renderClassifierCandidateQuestion(
        communityRuleQuestionTemplate(prompt.question, breaksTemplate),
        prompt.text,
      ),
      candidate: {
        candidateKind: 'community_prompt' as const,
        communityPromptId: prompt.id,
        storedCandidateId: null,
      },
    })),
  )
}
