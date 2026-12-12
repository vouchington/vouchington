import {
  classifierPrompt,
  classifierStructuralText,
  sanitizeClassifierExternalContent,
  sanitizeClassifierExternalContentParts,
  type ClassifierSafeText,
} from '@agents/classifiers/safe-content'

export type AgentCandidate = { topicId: string; name: string }

/** The topics already applied to the content, each name sanitized as a title. */
async function appliedTopics(names: readonly string[]): Promise<ClassifierSafeText> {
  if (names.length === 0) return classifierStructuralText('(none)')
  return sanitizeClassifierExternalContentParts(
    names.map(name => ({ content: name, isTitle: true })),
    ', ',
    { source: 'topics', contentType: 'applied_topics' },
  )
}

/** One `- name (id: uuid)` line per candidate; the id is database-generated, the name sanitized. */
async function candidateList(candidates: readonly AgentCandidate[]): Promise<ClassifierSafeText> {
  const lines = await Promise.all(
    candidates.map(async candidate => {
      const name = await sanitizeClassifierExternalContent(candidate.name, {
        source: 'topics',
        contentType: 'candidate_topic',
        isTitle: true,
        includeReminder: false,
      })
      return classifierPrompt`- ${name} (id: ${classifierStructuralText(candidate.topicId)})`
    }),
  )
  return classifierStructuralText(lines.join('\n'))
}

/**
 * The agent's first message: the subject's content, the topics it already has and the closed
 * candidate list. Every attacker-influenceable string goes through the classifier sanitizer; only
 * database-generated ids are structural.
 */
export async function buildAutotaggerAgentInput(input: {
  state: ClassifierSafeText
  appliedTopicNames: readonly string[]
  candidates: readonly AgentCandidate[]
}): Promise<string> {
  const applied = await appliedTopics(input.appliedTopicNames)
  const candidates = await candidateList(input.candidates)
  return classifierPrompt`${input.state}\n\nTopics already applied to this content:\n${applied}\n\nCandidate topics:\n${candidates}`
}
