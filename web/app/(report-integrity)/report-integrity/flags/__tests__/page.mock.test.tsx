import { describe, vi } from 'vitest'
import { registerReportIntegrityFlagsPageCases } from '@/test-helpers/app/integrity-flags-page-cases'
import {
  IntegrityFlagsBreadcrumbsDouble,
  IntegrityFlagsClientDouble,
} from '@/test-helpers/app/integrity-flags-page-doubles'

const { mockGetReportIntegrityFlags } = vi.hoisted(() => ({
  mockGetReportIntegrityFlags: vi.fn<VitestLooseMock>(),
}))

vi.mock(import('@/lib/api/server'), () => ({
  getReportIntegrityFlags: mockGetReportIntegrityFlags,
}))

vi.mock(import('@/lib/seo/metadata'), () => ({
  createNoIndexMetadata: vi.fn<VitestLooseMock>(() => ({})),
}))

vi.mock(import('@/components/ui/breadcrumb'), () => ({
  Breadcrumbs: IntegrityFlagsBreadcrumbsDouble,
}))

vi.mock(import('../report-integrity-flags-client'), () => ({
  ReportIntegrityFlagsClient: IntegrityFlagsClientDouble,
}))

import ReportIntegrityFlagsPage from '../page'

describe('ReportIntegrityFlagsPage', () => {
  registerReportIntegrityFlagsPageCases({
    Page: ReportIntegrityFlagsPage,
    getFlags: mockGetReportIntegrityFlags,
  })
})
