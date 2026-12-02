import { vi } from 'vitest'

// styles.mts reads copyrightYear() once at import, so the footer snapshots would otherwise change
// every January. Pin the year before any template module loads.
vi.mock<typeof import('@vouchington/email')>(
  import('@vouchington/email'),
  async importOriginal => ({
    ...(await importOriginal<typeof import('@vouchington/email')>()),
    copyrightYear: () => '2026',
  }),
)
