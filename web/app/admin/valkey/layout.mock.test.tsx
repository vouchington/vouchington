import { afterEach, describe, expect, it, vi } from 'vitest'
import { requireAdmin } from '@/lib/auth/require-admin'
import Layout, { metadata } from './layout'

vi.mock(import('@/lib/auth/require-admin'), () => ({
  requireAdmin: vi.fn<VitestLooseMock>(),
}))

vi.mock(import('@/lib/seo/metadata'), () => ({
  createNoIndexMetadata: (title?: string) => ({ title: title ?? null }),
}))

const mockRequireAdmin = vi.mocked(requireAdmin)

describe('valkey layout', () => {
  afterEach(() => {
    vi.clearAllMocks()
  })

  it('calls requireAdmin and renders children', async () => {
    mockRequireAdmin.mockResolvedValue({ id: 'u1', roles: ['administrator'] } as any)
    const result = await Layout({ children: <span>valkey</span> })
    expect(mockRequireAdmin).toHaveBeenCalledOnce()
    expect(metadata.title).toBe('Valkey | Admin')
    expect(result).toEqual(
      <div>
        <span>valkey</span>
      </div>,
    )
  })
})
