import { vi } from 'vitest'
import { createNextLinkMock } from '@/test-helpers/components/topics/next-link-dynamic-mocks'

vi.mock(import('next/link'), () => createNextLinkMock())

vi.mock(import('@/lib/api/client/topics'), () => ({
  updateTopic: vi.fn<VitestLooseMock>(),
}))

vi.mock(import('@/lib/api/client/topic-additional-hostnames'), () => ({
  addAdditionalHostname: vi.fn<VitestLooseMock>(),
  removeAdditionalHostname: vi.fn<VitestLooseMock>(),
}))

vi.mock(import('@/lib/api/client'), () => ({
  deleteRssFeed: vi.fn<VitestLooseMock>(),
  getRssFeedCrawls: vi.fn<VitestLooseMock>().mockResolvedValue({ results: [] }),
  refreshRssFeed: vi.fn<VitestLooseMock>(),
  updateRssFeed: vi.fn<VitestLooseMock>(),
}))

vi.mock(
  import('sonner'),
  () =>
    ({
      toast: { success: vi.fn<VitestLooseMock>(), error: vi.fn<VitestLooseMock>() },
    }) as unknown as typeof import('sonner'),
)

export const baseManageSourceInitialData = {
  additionalHostnames: [],
  crawls: [],
  loading: false,
  primaryHostname: null,
  rssFeed: null,
  topicName: 'Topic',
}
