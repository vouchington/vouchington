import { describe, expect, it } from 'vitest'
import {
  ELECTED_RELATION_SUBJECT_FAMILIES,
  ELECTED_RELATION_TABLES,
  ENTITY_VOTE_TABLES,
  VOTE_BALLOT_ENTITY_COLUMNS,
} from '@data-stores/psql/config-driven/utils/election-schema-config'
import { entityRelationMetadatum } from '@voucha/types/entities/entity-relations-metadata'
import { voteTables } from '../vote-ballot-tables.mts'

describe('vote-ballot-tables literal union completeness', () => {
  it('matches every concrete vote table and entity column in voteTables', () => {
    const expectedTables = [
      ...ENTITY_VOTE_TABLES,
      ...ELECTED_RELATION_TABLES.map(table => `${table}__votes`),
    ].toSorted()
    expect(voteTables.map(entry => entry.table).toSorted()).toEqual(expectedTables)
    const allowedColumns = new Set<string>(VOTE_BALLOT_ENTITY_COLUMNS)
    for (const entry of voteTables) {
      expect(allowedColumns.has(entry.entityColumn)).toBe(true)
    }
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
