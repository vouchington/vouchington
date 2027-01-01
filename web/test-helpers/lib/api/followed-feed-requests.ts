import { vi } from 'vitest'

const get = vi.hoisted(() => vi.fn<VitestLooseMock>())
vi.mock(
  import('@/lib/api/server/instance'),
  () => ({ serverApi: { get } }) as unknown as typeof import('@/lib/api/server/instance'),
)
export { get }
