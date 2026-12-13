import { randomUUID } from 'node:crypto'
import { write } from '@data-stores/psql'
import { onTestFinished } from 'vitest'

// A temporary table would be invisible to the second connection racing the operator.
export async function createPartitionRaceNamespace() {
  const schema = `partition_race_${randomUUID().replaceAll('-', '')}`
  await write(`/* testPartitionRace:createSchema */ CREATE SCHEMA ${schema}`)
  onTestFinished(async () => {
    await write(`/* testPartitionRace:dropSchema */ DROP SCHEMA ${schema} CASCADE`)
  })
  return schema
}
