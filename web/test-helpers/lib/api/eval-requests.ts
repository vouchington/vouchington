import { vi } from 'vitest'
const { get, post, patch, remove, put } = vi.hoisted(() => ({
  get: vi.fn<VitestLooseMock>(),
  post: vi.fn<VitestLooseMock>(),
  patch: vi.fn<VitestLooseMock>(),
  put: vi.fn<VitestLooseMock>(),
  remove: vi.fn<VitestLooseMock>(),
}))
vi.mock(
  import('@/lib/api/client/instance'),
  () =>
    ({
      clientApi: { get, post, patch, put, delete: remove },
    }) as unknown as typeof import('@/lib/api/client/instance'),
)
vi.mock(
  import('@/lib/api/server/instance'),
  () => ({ serverApi: { get } }) as unknown as typeof import('@/lib/api/server/instance'),
)
export { get, post, patch, put, remove }
