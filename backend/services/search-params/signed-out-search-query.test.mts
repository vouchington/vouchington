import { describe, expect, it } from 'vitest'
import { toSignedOutSearchQuery } from './signed-out-search-query.mts'

describe('toSignedOutSearchQuery', () => {
  it.each([
    [
      'searches the semantic words as text',
      { semantic_search_query: 'cards', limit: '5' },
      { text_search_query: 'cards', limit: '5' },
    ],
    [
      'keeps an explicit text query',
      { semantic_search_query: 'cards', text_search_query: 'amex' },
      { text_search_query: 'amex' },
    ],
    ['keeps q', { semantic_search_query: 'cards', q: '#amex' }, { q: '#amex' }],
    [
      'ignores a blank text query',
      { semantic_search_query: 'cards', text_search_query: '', q: '' },
      { text_search_query: 'cards', q: '' },
    ],
    ['leaves other queries alone', { q: 'cards' }, { q: 'cards' }],
  ])('%s', (_name, query, expected) => {
    expect(toSignedOutSearchQuery(query)).toEqual(expected)
  })
})
