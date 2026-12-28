import { afterAll } from 'vitest'
import { gracefulShutdown } from '../../backend/data-stores/graceful-shutdown/index.mts'

// Keep the setup registry even if the test resets the application modules.
// oxlint-disable-next-line vitest/require-top-level-describe -- This preload closes the file's data stores after its final queue drain.
afterAll(gracefulShutdown)
