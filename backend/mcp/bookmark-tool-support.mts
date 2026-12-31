import { entityRelationMetadatum } from '@services/entity-relations/metadata'

// Series actions use a visible member post as the REST reference. MCP batches use direct targets
// and support the save, follow, mute, block, and read predicates.
export const BOOKMARK_TOOL_PREDICATES = ['save', 'follow', 'mute', 'block', 'read'] as const

const BOOKMARK_TOOL_RELATIONS = entityRelationMetadatum.filter(
  relation =>
    relation.subject_type === 'user' &&
    relation.object_type !== 'experience_series' &&
    relation.is_bookmark &&
    (BOOKMARK_TOOL_PREDICATES as readonly string[]).includes(relation.predicate),
)

export const BOOKMARK_TOOL_ENTITY_TYPES = [
  ...new Set(BOOKMARK_TOOL_RELATIONS.map(relation => relation.object_type)),
]

export type BookmarkToolArgs = {
  entity_type: string
  entity_id: string
  predicate: string
}

const ENTITY_REFERENCE = { type: 'string' }

/** One bookmark relation. `remove_bookmark` still takes a single entity. */
export const BOOKMARK_TOOL_PARAMETERS = {
  type: 'object',
  properties: {
    entity_type: {
      type: 'string',
      enum: BOOKMARK_TOOL_ENTITY_TYPES,
      description: 'Entity type.',
    },
    entity_id: ENTITY_REFERENCE,
    predicate: {
      type: 'string',
      enum: BOOKMARK_TOOL_PREDICATES,
    },
  },
  required: ['entity_type', 'entity_id', 'predicate'],
  additionalProperties: false,
}
