import { write } from '@data-stores/psql'
import { caches } from '@services/entity-cache/caches'
import sql from 'sql-template-strings'

export type Country = {
  id: number
  code: string
  name: string
}

const readCountries = caches.countries.cacheGetByAny(async (_key: string) => {
  const { rows } = await write(sql`/* getCountries */
    SELECT id, code, name
    FROM countries
    ORDER BY name ASC
  `)
  return rows as Country[]
})

export async function getCountries(): Promise<Country[]> {
  return (await readCountries('all')) ?? []
}
