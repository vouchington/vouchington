import { afterAll } from 'vitest'
import { onGracefulShutdown } from '../../backend/data-stores/graceful-shutdown/index.mts'

// Run registered callbacks and drains before the stores close. Under NODE_ENV=test
// this invokes the setup registry without sending a signal or scheduling an exit.
// oxlint-disable-next-line vitest/require-top-level-describe -- This preload closes the file's data stores after its final queue drain.
afterAll(() => onGracefulShutdown('SIGTERM'))
