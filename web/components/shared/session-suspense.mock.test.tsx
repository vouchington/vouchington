import { Suspense } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getCurrentUser } from '@/lib/auth/get-current-user'
import { SessionSuspense } from './session-suspense'

vi.mock<typeof import('@/lib/auth/get-current-user')>(
  import('@/lib/auth/get-current-user'),
  () => ({
    getCurrentUser: vi.fn<typeof getCurrentUser>(),
  }),
)

describe('SessionSuspense', () => {
  const children = <div>Section</div>
  const fallback = <div>Skeleton</div>

  beforeEach(() => {
    vi.mocked(getCurrentUser).mockReset()
  })

  it('renders the children in place without a session', async () => {
    vi.mocked(getCurrentUser).mockResolvedValue(null)

    await expect(SessionSuspense({ children, fallback })).resolves.toBe(children)
  })

  it('adds a boundary with the fallback for a signed-in viewer', async () => {
    vi.mocked(getCurrentUser).mockResolvedValue({ id: 'viewer' } as never)

    const element = await SessionSuspense({ children, fallback })

    expect(element).toMatchObject({ type: Suspense, props: { children, fallback } })
  })
})
