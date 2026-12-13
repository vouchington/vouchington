export type ClassifierPrimitive = 'noul' | 'choice' | 'score' | 'agent' | 'generate'
export type ClassifierCandidateKind = 'topic' | 'story' | 'community_prompt'
export type ClassifierModelProvider = 'openai' | 'typesafe'

export type ClassifierThresholds = {
  lower: number
  upper: number
}
