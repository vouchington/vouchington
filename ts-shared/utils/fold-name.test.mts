import { describe, expect, it } from 'vitest'
import { foldName } from './fold-name.mts'

describe('foldName', () => {
  it.each([
    ['Configuración', 'configuracion'],
    ['CRE\u0301DIT', 'credit'],
    ['東京 Tower', '東京 tower'],
  ])('folds %s for page search', (name, expected) => {
    expect(foldName(name)).toBe(expected)
  })
})
