import { describe, expect, it } from 'vitest'
import {
  ELECTED_RELATION_SUBJECT_FAMILIES,
  ELECTED_RELATION_TABLES,
  ENTITY_VOTE_TABLES,
  VOTE_BALLOT_ENTITY_COLUMNS,
  VOTE_SCHEMA_CONFIGS,
} from '@data-stores/psql/config-driven/utils/election-schema-config'
import {
  entityRelationMetadatum,
  getEntityRelationVoteTableName,
} from '@voucha/types/entities/entity-relations-metadata'
import { voteTables } from '../cleanup-vote-ballot-candidates.mts'

describe('vote-ballot-tables literal union completeness', () => {
  it('matches every concrete vote table and entity column in voteTables', () => {
    expect(voteTables.map(entry => entry.table).toSorted()).toEqual(
      [
        ...ENTITY_VOTE_TABLES,
        ...ELECTED_RELATION_TABLES.map(table => `${table}__votes`),
      ].toSorted(),
    )
    const allowedColumns = new Set<string>(VOTE_BALLOT_ENTITY_COLUMNS)
    for (const entry of voteTables) expect(allowedColumns.has(entry.entityColumn)).toBe(true)
    expect(voteTables).toEqual([
      ...VOTE_SCHEMA_CONFIGS.map(config => ({
        table: config.voteTable,
        entityColumn: config.entityIdColumn,
      })),
      ...entityRelationMetadatum
        .filter(metadata => metadata.election)
        .map(metadata => ({
          table: getEntityRelationVoteTableName(metadata),
          entityColumn: 'entity_relation_id',
        })),
    ])
  })

  it('matches every elected relation table and subject family in entityRelationMetadatum', () => {
    const elected = entityRelationMetadatum.filter(metadata => metadata.election)
    expect(elected.map(metadata => metadata.table_name).toSorted()).toEqual(
      [...ELECTED_RELATION_TABLES].toSorted(),
    )
    expect([...new Set(elected.map(metadata => metadata.subject_type))].toSorted()).toEqual(
      [...ELECTED_RELATION_SUBJECT_FAMILIES].toSorted(),
    )
  })
})
