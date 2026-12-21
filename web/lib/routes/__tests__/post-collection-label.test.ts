import { describe, expect, it } from 'vitest'
import { createTranslator } from '@ts-shared/ui-messages'
import { catalogTreeForLocale } from '@ts-shared/ui-messages/load-catalog-json'
import { getPostCollectionLabel } from '../post-collection-label'

describe('post collection breadcrumbs', () => {
  it.each([
    ['review', 'Reviews'],
    ['experience', 'Experiences'],
    ['article', 'Articles'],
    ['blog-post', 'Blog Posts'],
    ['story', 'Stories'],
    ['discussion', 'Discussions'],
    ['link', 'Links'],
  ])('resolves %s through the catalog', (slug, label) => {
    const t = createTranslator('en', catalogTreeForLocale('en'))
    expect(getPostCollectionLabel(slug, key => `translated ${t(key)}`)).toBe(`translated ${label}`)
  })
})
