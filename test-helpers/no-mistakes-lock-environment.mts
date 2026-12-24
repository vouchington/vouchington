import { resolve } from 'node:path'

// Config-time setup, so thread workers inherit it: a native addon reads the process environment,
// not a worker's copy. Without it, tests that call no-mistakes wait on the per-user lock while any
// other checkout runs a long check, and time out.
process.env.NO_MISTAKES_LOCK_DIR = resolve(import.meta.dirname, '../.cache/no-mistakes-test-lock')
