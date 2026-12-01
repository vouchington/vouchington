import '@/test-helpers/i18n/mock-json-messages'
import { describe, expect, it, vi } from 'vitest'

vi.mock(import('@/lib/i18n/get-resolved-ui-locale'), () => ({
  getResolvedUiLocale: vi.fn<VitestLooseMock>().mockResolvedValue('fr'),
}))

import { generateMetadata } from './page'

describe('designated-agent page metadata', () => {
  it('has its own title in the viewer locale', async () => {
    expect(await generateMetadata()).toMatchObject({ title: "Statut de l'agent désigné" })
  })
})
