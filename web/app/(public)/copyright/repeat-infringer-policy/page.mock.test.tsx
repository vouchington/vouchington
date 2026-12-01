import '@/test-helpers/i18n/mock-json-messages'
import { describe, expect, it, vi } from 'vitest'

vi.mock(import('@/lib/i18n/get-resolved-ui-locale'), () => ({
  getResolvedUiLocale: vi.fn<VitestLooseMock>().mockResolvedValue('en-US'),
}))

import { generateMetadata } from './page'

describe('repeat-infringer-policy page metadata', () => {
  it('has its own title', async () => {
    expect(await generateMetadata()).toMatchObject({ title: 'Repeat-infringer policy' })
  })
})
