import { vi } from 'vitest'

/** Import first in a page test that is not about breadcrumbs: the trail repeats the page title and reads the URL. */
vi.mock(import('@/components/shared/path-breadcrumbs'), () => ({ PathBreadcrumbs: () => <span /> }))
