import type { ClassifierDecisionScope } from '@services/classifiers/types'

/** One exact remote candidate and pinned threshold snapshot of a run's reserved decision batch. */
type RemoteCandidate = {
  topicId: string
  candidateId: string
  thresholdId: string
  lower: number
  upper: number
}

export type RunPrompt = {
  promptVersionId: string
  resolvedProvider: string
  resolvedModel: string
}

type RemotePlanBase = RunPrompt & {
  classifierId: string
  /** The scope of the run's decision batch; every remote input and persisted result must carry it. */
  scope: ClassifierDecisionScope
}

/** Topic candidates, pinned by the configuration or captured when the receipt is reserved. */
export type TopicRemotePlan = RemotePlanBase & {
  candidateKind: 'topic'
  /** Candidates and thresholds pinned by the configuration; empty when the run captures its own. */
  candidates: readonly RemoteCandidate[]
  /** True when the run's topic candidates are captured at reservation instead of pinned. */
  capturedCandidates: boolean
}

/**
 * Community moderation prompts, pinned by the configuration. They have no stored candidate or
 * threshold revision: every result carries the prompt version's default thresholds.
 */
type CommunityPromptRemotePlan = RemotePlanBase & {
  candidateKind: 'community_prompt'
  promptIds: readonly string[]
}

/**
 * Story-clustering candidates, always captured when the receipt is reserved. They have no stored
 * candidate or threshold revision: every result carries the prompt version's default thresholds.
 */
type StoryRemotePlan = RemotePlanBase & { candidateKind: 'story' }

export type RemotePlan = TopicRemotePlan | CommunityPromptRemotePlan | StoryRemotePlan
