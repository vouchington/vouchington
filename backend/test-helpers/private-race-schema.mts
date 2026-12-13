import { randomUUID } from 'node:crypto'
import { write } from '@data-stores/psql'
import { onTestFinished } from 'vitest'

// The racing connections must see the same committed fixtures. Temporary tables are session-local.
export async function createPrivateRaceSchema() {
  const schema = `test_race_${randomUUID().replaceAll('-', '')}`
  await write(`/* testRace:createSchema */ CREATE SCHEMA ${schema}`)
  onTestFinished(async () => {
    await write(`/* testRace:dropSchema */ DROP SCHEMA ${schema} CASCADE`)
  })
  return schema
}
