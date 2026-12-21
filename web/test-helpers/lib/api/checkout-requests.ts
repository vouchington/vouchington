import { vi } from 'vitest'

const { post, captureException } = vi.hoisted(() => ({
  post: vi.fn<VitestLooseMock>(),
  captureException: vi.fn<VitestLooseMock>(),
}))
vi.mock(import('@sentry/nextjs'), () => ({ captureException }) as never)
vi.mock(import('@/lib/api/server/instance'), async importOriginal => ({
  ...(await importOriginal()),
  serverApi: {
    post,
  } as unknown as typeof import('@/lib/api/server/instance').serverApi,
}))
export { post, captureException }
