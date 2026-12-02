import {
  VOTE_SCHEMA_CONFIGS,
  type VoteBallotEntityColumn,
  type VoteBallotTable,
} from '@data-stores/psql/config-driven/utils/election-schema-config'
import {
  entityRelationMetadatum,
  getEntityRelationVoteTableName,
} from '@voucha/types/entities/entity-relations-metadata'

export type { VoteBallotEntityColumn, VoteBallotTable }

export type VoteBallotTableConfig = {
  table: VoteBallotTable
  entityColumn: VoteBallotEntityColumn
}

/** Every concrete ballot table, with the column naming the entity being voted on. */
export const voteTables: readonly VoteBallotTableConfig[] = [
  ...VOTE_SCHEMA_CONFIGS.map(config => ({
    table: config.voteTable,
    entityColumn: config.entityIdColumn,
  })),
  ...entityRelationMetadatum.flatMap(metadata =>
    metadata.election
      ? [
          {
            table: getEntityRelationVoteTableName(metadata) as VoteBallotTable,
            entityColumn: 'entity_relation_id' as const,
          },
        ]
      : [],
  ),
]
