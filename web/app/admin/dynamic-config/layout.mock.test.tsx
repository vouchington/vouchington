import '@/test-helpers/i18n/mock-json-messages'
import { describe, expect, it, vi } from 'vitest'
import { createNoIndexMetadata } from '@/lib/seo/metadata'
import DynamicConfigLayout, { generateMetadata } from './layout'

vi.mock(import('@/lib/seo/metadata'), () => ({
  createNoIndexMetadata: vi.fn<VitestLooseMock>((title?: string) => ({
    title,
    robots: { index: false, follow: false },
  })),
}))

describe('DynamicConfigLayout', () => {
  it('sets a page-specific localized title instead of inheriting generic Admin', async () => {
    const metadata = await generateMetadata()

    expect(createNoIndexMetadata).toHaveBeenCalledWith('Dynamic Config | Admin')
    expect(metadata.title).toBe('Dynamic Config | Admin')
    expect(metadata.title).not.toBe('Admin')
  })

  it('renders children directly without an admin-only gate so viewer roles keep access', () => {
    const child = <div data-testid='dynamic-config-child'>content</div>
    expect(DynamicConfigLayout({ children: child })).toBe(child)
  })
})
