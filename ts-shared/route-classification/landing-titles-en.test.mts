import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { EXPLORE_GROUPS } from './explore-index.mts'
import { LANDING_PATHS } from './landing-paths.mts'
import { LANDING_TITLES_EN } from './landing-titles-en.mts'

function readCatalog<T>(file: string): T[] {
  const url = new URL(`../../localization/catalog/${file}`, import.meta.url)
  return JSON.parse(readFileSync(url, 'utf8')) as T[]
}

describe('English landing page titles', () => {
  it('match the copy catalog for every landing page', () => {
    const copyIds = new Map(
      readCatalog<{ alias: string; consumer: string; copyId: string }>('aliases.json')
        .filter(({ consumer }) => consumer === 'web')
        .map(({ alias, copyId }) => [alias, copyId]),
    )
    const english = new Map(
      readCatalog<{ id: string; value: string }>('translations/en-US.json').map(({ id, value }) => [
        id,
        value,
      ]),
    )
    const titleKeys: Array<[string, string]> = [
      ['/explore', 'shared.articleLanding.index.title'],
      ...EXPLORE_GROUPS.flatMap(({ pages }) =>
        pages.map(({ href, title }): [string, string] => [href, title]),
      ),
    ]

    expect(LANDING_TITLES_EN).toEqual(
      Object.fromEntries(titleKeys.map(([path, key]) => [path, english.get(copyIds.get(key)!)])),
    )
    expect(Object.keys(LANDING_TITLES_EN).toSorted()).toEqual([...LANDING_PATHS].toSorted())
  })
})
