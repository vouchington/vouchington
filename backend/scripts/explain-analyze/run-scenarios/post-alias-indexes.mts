// Post edits soft-delete old aliases. Only the two active subject indexes
// restrict the probe to the post's current, write-bounded hashtag set.
export const activePostAliases = {
  kind: 'boundedIndexRead',
  relation: 'relation__post__category__topic_alias',
  index: 'relation__post__category__top_subject_id_created_at_object_idx1',
  alternateIndex: 'relation__post__category__top_subject_id_votes_score_sort__idx1',
  keys: ['subject_id'],
} as const

export const aliasPostIndex = 'relation__post__category__topic_alias__object_id_subject_id_idx'

export const topicAliasById = {
  kind: 'boundedIndexRead',
  relation: 'topic_aliases',
  index: 'topic_aliases_pkey',
  keys: ['id'],
} as const
