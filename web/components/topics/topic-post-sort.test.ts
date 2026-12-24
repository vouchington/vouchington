import { esMessages } from '@ts-shared/test-helpers/locale-catalogs.mts'
import { createTranslator } from '@ts-shared/ui-messages'
import { describe, expect, it } from 'vitest'
import { getTopicPostSort, topicPostSortOptions } from './topic-post-sort'

describe('getTopicPostSort', () => {
  it('preserves relevance sort emitted by search filters', () => {
    expect(getTopicPostSort('relevance', null)).toBe('relevance')
    expect(getTopicPostSort('relevance', { id: 'user-1' } as never)).toBe('relevance')
  })

  it('falls back to viewer-appropriate defaults for unsupported sorts', () => {
    expect(getTopicPostSort('unsupported', null)).toBe('new')
    expect(getTopicPostSort('unsupported', { id: 'user-1' } as never)).toBe('following_new')
  })
})

describe('topicPostSortOptions', () => {
  it('names and explains the choices in Spanish', () => {
    expect(topicPostSortOptions(createTranslator('es', esMessages))).toEqual([
      {
        label: 'Siguiendo',
        value: 'following_new',
        description: 'Primero las personas que sigues',
      },
      { label: 'Popular', value: 'hot', description: 'Ordenar por puntuación de tendencia' },
      { label: 'Nuevo', value: 'new', description: 'Ordenar por más reciente' },
    ])
  })
})
