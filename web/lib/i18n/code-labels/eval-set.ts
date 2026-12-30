import type { MessageKey, Translator } from '@ts-shared/ui-messages'
import type { Suite } from '@/types/evals'

type CreateInput = Exclude<Suite['grader_kind'], 'classifier'>
type EvalSetType = {
  id: string
  name: MessageKey
  description: MessageKey
  create: { classifier: string } | { graderKind: CreateInput }
}

/** Every kind of set an administrator can create, and the one place that names them. */
export const EVAL_SET_TYPES: readonly EvalSetType[] = [
  {
    id: 'post-moderation',
    name: 'evals.typePostModeration',
    description: 'evals.typePostModerationHelp',
    create: { classifier: 'post-classifier' },
  },
  {
    id: 'topic-tagging',
    name: 'evals.typeTopicTagging',
    description: 'evals.typeTopicTaggingHelp',
    create: { classifier: 'tagging' },
  },
  {
    id: 'community-rules',
    name: 'evals.typeCommunityRules',
    description: 'evals.typeCommunityRulesHelp',
    create: { classifier: 'community-moderation' },
  },
  {
    id: 'story-clustering',
    name: 'evals.storyClustering',
    description: 'evals.typeStoryClusteringHelp',
    create: { graderKind: 'story_choice' },
  },
  {
    id: 'story-writing',
    name: 'evals.typeStoryWriting',
    description: 'evals.typeStoryWritingHelp',
    create: { graderKind: 'story_post' },
  },
  {
    id: 'autotagger',
    name: 'evals.typeAutotagger',
    description: 'evals.typeAutotaggerHelp',
    create: { graderKind: 'topics' },
  },
]

export function evalSetType(suite: Pick<Suite, 'grader_kind' | 'classifier'>) {
  return EVAL_SET_TYPES.find(({ create }) =>
    'graderKind' in create
      ? create.graderKind === suite.grader_kind
      : suite.grader_kind === 'classifier' && create.classifier === suite.classifier,
  )
}

/** The API has no set name, so a set is named for what it tests; an unknown one keeps its slug. */
export function evalSetName(suite: Pick<Suite, 'grader_kind' | 'classifier'>, t: Translator) {
  const type = evalSetType(suite)
  return type ? t(type.name) : suite.classifier
}
