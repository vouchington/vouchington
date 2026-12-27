import '@/test-helpers/i18n/mock-json-messages'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { mockGetCurrentUser, mockGetEvalWorkspace, mockNotFound, mockRequireAdmin } = vi.hoisted(
  () => ({
    mockGetCurrentUser: vi.fn<VitestLooseMock>(),
    mockGetEvalWorkspace: vi.fn<VitestLooseMock>(),
    mockNotFound: vi.fn<VitestLooseMock>(() => {
      throw new Error('NEXT_NOT_FOUND')
    }),
    mockRequireAdmin: vi.fn<VitestLooseMock>(),
  }),
)

vi.mock(
  import('next/navigation'),
  () => ({ notFound: mockNotFound }) as unknown as typeof import('next/navigation'),
)
vi.mock(import('@/lib/auth/get-current-user'), () => ({ getCurrentUser: mockGetCurrentUser }))
vi.mock(import('@/lib/auth/require-admin'), () => ({ requireAdmin: mockRequireAdmin }))
vi.mock(import('@/lib/api/server/evals'), () => ({ getEvalWorkspace: mockGetEvalWorkspace }))
vi.mock(import('@/lib/seo/metadata'), () => ({
  createNoIndexMetadata: vi.fn<VitestLooseMock>((title?: string) => ({
    title,
    robots: { index: false },
  })),
}))
vi.mock(import('@/components/evals/workspace'), () => ({
  EvalWorkspace: () => <div>Eval workspace</div>,
}))
vi.mock(import('@/components/evals/embedding-calibration'), () => ({
  EmbeddingCalibration: () => <div>Embedding calibration</div>,
}))

import AdminEvalsPage, { generateMetadata } from './page'

describe('AdminEvalsPage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockGetCurrentUser.mockResolvedValue({ id: 'admin-1', roles: ['administrator'] })
    mockRequireAdmin.mockResolvedValue({ id: 'admin-1', roles: ['administrator'] })
    mockGetEvalWorkspace.mockResolvedValue({ enabled: false })
  })

  it('calls notFound when eval workspace is unavailable', async () => {
    mockGetEvalWorkspace.mockResolvedValue(null)
    await expect(AdminEvalsPage()).rejects.toThrow('NEXT_NOT_FOUND')
  })

  describe('generateMetadata', () => {
    it('returns empty metadata for non-administrators', async () => {
      mockGetCurrentUser.mockResolvedValue({ id: 'user-1', roles: [] })
      await expect(generateMetadata()).resolves.toEqual({})
      expect(mockGetEvalWorkspace).not.toHaveBeenCalled()
    })

    it('returns empty metadata when eval workspace is unavailable', async () => {
      mockGetEvalWorkspace.mockResolvedValue(null)
      await expect(generateMetadata()).resolves.toEqual({})
    })

    it('returns titled noindex metadata when eval workspace is available to admins', async () => {
      const metadata = await generateMetadata()
      expect(metadata).toEqual({
        title: expect.stringMatching(/\S+/),
        robots: { index: false },
      })
    })
  })
})
