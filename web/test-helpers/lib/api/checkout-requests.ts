import { vi } from 'vitest'

const post = vi.hoisted(() => vi.fn<VitestLooseMock>())
vi.mock(import('@/lib/api/server/instance'), async importOriginal => ({
  ...(await importOriginal()),
  serverApi: {
    post,
  } as unknown as typeof import('@/lib/api/server/instance').serverApi,
}))
export { post }
