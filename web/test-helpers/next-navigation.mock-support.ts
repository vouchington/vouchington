// Import before the component under test: a form with UnsavedChangesGuard needs an app router.
import { vi } from 'vitest'
import { navMockModule } from '@/test-helpers/next-navigation-mock'

vi.mock(import('next/navigation'), async importOriginal => ({
  ...(await importOriginal()),
  ...(navMockModule as unknown as typeof import('next/navigation')),
}))
