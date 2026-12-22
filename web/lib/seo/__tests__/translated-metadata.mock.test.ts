import { createTranslator } from '@ts-shared/ui-messages'
import { esMessages } from '@ts-shared/test-helpers/locale-catalogs.mts'
import { describe, expect, it, vi } from 'vitest'
import { getTranslations } from '@/lib/i18n/get-translations'
import { translatedNoIndexMetadata } from '../translated-metadata'

vi.mock(import('@/lib/i18n/get-translations'), () => ({
  getTranslations: vi.fn<VitestLooseMock>(),
}))

describe('translatedNoIndexMetadata', () => {
  it('builds a no-index title in the language of the request', async () => {
    vi.mocked(getTranslations).mockResolvedValue(createTranslator('es', esMessages))

    const metadata = await translatedNoIndexMetadata('extracted.cards.page.cards_a52fcbbc')()

    expect(metadata.title).toBe('Tarjetas')
    expect(metadata.robots).toMatchObject({ index: false })
  })
})
