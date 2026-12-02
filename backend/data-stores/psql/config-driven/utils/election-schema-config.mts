export const ENTITY_VOTE_TABLES = [
  'post_votes',
  'topic_votes',
  'hostname_votes',
  'rss_feed_item_votes',
  'agent_moderation_votes',
  'user_vouch_votes',
] as const

export const ELECTED_RELATION_TABLES = [
  'relation__user__category__topic',
  'relation__post__category__topic',
  'relation__post__category__topic_alias',
  'relation__post__related__post',
  'relation__post__related__url',
  'relation__topic__related__topic',
  'relation__topic__category__topic',
  'relation__topic__publisher_type__topic',
  'relation__topic__faq__post',
  'relation__topic__related__post',
  'relation__topic__related__url',
  'relation__topic__faq__url',
  'relation__topic__guide__url',
  'relation__topic__landing_page__url',
  'relation__topic__terms_of_service__url',
  'relation__rss_feed_item__category__topic',
  'relation__rss_feed_item__category__topic_alias',
] as const

export const ELECTED_RELATION_SUBJECT_FAMILIES = ['user', 'post', 'topic', 'rss_feed_item'] as const

export const VOTE_BALLOT_ENTITY_COLUMNS = [
  'post_id',
  'topic_id',
  'hostname_id',
  'rss_feed_item_id',
  'agent_moderation_id',
  'target_user_id',
  'entity_relation_id',
] as const

export type ElectedRelationTable = (typeof ELECTED_RELATION_TABLES)[number]
export type ElectedRelationSubjectFamily = (typeof ELECTED_RELATION_SUBJECT_FAMILIES)[number]
export type VoteBallotTable = (typeof ENTITY_VOTE_TABLES)[number] | `${ElectedRelationTable}__votes`
export type VoteBallotEntityColumn = (typeof VOTE_BALLOT_ENTITY_COLUMNS)[number]

export type VoteSchemaConfig = {
  entityType: string
  entityTable: string
  voteTable: (typeof ENTITY_VOTE_TABLES)[number]
  entityIdColumn: Exclude<VoteBallotEntityColumn, 'entity_relation_id'> // the FK column name in the vote table (simple FK case)
  entityKeyColumns: string[] // PK/unique columns of entity used for FK reference
  entitySortColumns?: string[] // columns after votes_score_sort in sort index; defaults to entityKeyColumns
  voteAdditionalColumnComments?: Record<string, string>
  voteAdditionalColumns?: string[] // extra columns on vote table (e.g. for composite FK)
  voteTableConstraints?: string[] // extra constraints (e.g. composite FK)
  voteScoreConstraint?: string // nullable score-domain CHECK
  tracksNeutralScore?: boolean
  tracksSemanticScore?: boolean
  deletedAtFilter?: boolean // when true, votes_score_sort indexes exclude deleted_at IS NOT NULL rows
}

export const VOTE_SCHEMA_CONFIGS: VoteSchemaConfig[] = [
  {
    entityType: 'post',
    entityTable: 'posts',
    voteTable: 'post_votes',
    entityIdColumn: 'post_id',
    entityKeyColumns: ['id'],
    entitySortColumns: ['id DESC'],
    voteAdditionalColumns: [
      'post_id UUID NOT NULL',
      'outbound_activitypub_like_activity_id UUID',
      'outbound_activitypub_original_like_activity_id UUID',
      'outbound_activitypub_distributed_at TIMESTAMPTZ',
      'ballot_retention_deferred_at TIMESTAMPTZ',
    ],
    voteAdditionalColumnComments: {
      outbound_activitypub_like_activity_id:
        'Outbound ActivityPub Like identity, set only on the ballot that moves a user from a non-Like to a Like; concurrent requests from the same prior ballot share it.',
      outbound_activitypub_original_like_activity_id:
        'The Like identity undone by this ballot, set only on the ballot that moves a user from a Like to a non-Like.',
      outbound_activitypub_distributed_at:
        'Set when all follower-page delivery jobs for this ballot event have been admitted.',
      ballot_retention_deferred_at:
        'Marks a pending outbound ActivityPub source for deletion after the supported replay horizon.',
    },
    voteTableConstraints: ['FOREIGN KEY (post_id) REFERENCES posts (id) ON DELETE CASCADE'],
    deletedAtFilter: true,
    voteScoreConstraint: 'CHECK (score IS NULL OR score BETWEEN -2 AND 2)',
    tracksNeutralScore: true,
    tracksSemanticScore: true,
  },
  {
    entityType: 'topic',
    entityTable: 'topics',
    voteTable: 'topic_votes',
    entityIdColumn: 'topic_id',
    entityKeyColumns: ['id'],
    entitySortColumns: ['id DESC'],
    deletedAtFilter: true,
    voteScoreConstraint: 'CHECK (score IS NULL OR score BETWEEN -2 AND 2)',
    tracksNeutralScore: true,
    tracksSemanticScore: true,
  },
  {
    entityType: 'hostname',
    entityTable: 'url_hostnames',
    voteTable: 'hostname_votes',
    entityIdColumn: 'hostname_id',
    entityKeyColumns: ['id'],
    entitySortColumns: ['id DESC'],
    voteScoreConstraint: 'CHECK (score IS NULL OR score BETWEEN -2 AND 2)',
    tracksNeutralScore: true,
    tracksSemanticScore: true,
  },
  {
    entityType: 'rss_feed_item',
    entityTable: 'rss_feed_items',
    voteTable: 'rss_feed_item_votes',
    entityIdColumn: 'rss_feed_item_id',
    entityKeyColumns: ['id'],
    entitySortColumns: ['id DESC'],
    deletedAtFilter: true,
    voteScoreConstraint: 'CHECK (score IS NULL OR score BETWEEN -2 AND 2)',
    tracksNeutralScore: true,
    tracksSemanticScore: true,
  },
  {
    entityType: 'agent_moderation',
    entityTable: 'agent_moderations',
    voteTable: 'agent_moderation_votes',
    entityIdColumn: 'agent_moderation_id',
    entityKeyColumns: ['post_id', 'id'],
    entitySortColumns: ['post_id', 'id'],
    voteAdditionalColumns: ['post_id UUID NOT NULL', 'agent_moderation_id UUID NOT NULL'],
    voteAdditionalColumnComments: {
      post_id: 'Post scope paired with the concrete agent moderation ballot target.',
    },
    voteTableConstraints: [
      'FOREIGN KEY (post_id, agent_moderation_id) REFERENCES agent_moderations (post_id, id) ON DELETE CASCADE',
    ],
    deletedAtFilter: true,
    // Historic Neutral rows remain immutable audit events. Public mutation validation prevents
    // new Neutral ballots for this binary policy, while current reads treat an old 0 as no ballot.
    voteScoreConstraint: 'CHECK (score IS NULL OR score IN (-1, 0, 1))',
  },
  {
    entityType: 'user_vouch',
    entityTable: 'users',
    voteTable: 'user_vouch_votes',
    entityIdColumn: 'target_user_id',
    entityKeyColumns: ['id'],
    deletedAtFilter: true,
    voteScoreConstraint: 'CHECK (score IS NULL OR score BETWEEN -2 AND 2)',
    tracksNeutralScore: true,
    tracksSemanticScore: true,
  },
]
