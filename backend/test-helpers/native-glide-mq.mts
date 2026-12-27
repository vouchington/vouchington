import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'

// Resolve the installed SDK outside the test-provider alias. Bun's pass-through mock can make
// this entry asynchronous, so even the native helper must wait for it before creating workers.
const nativeEntry = createRequire(import.meta.url).resolve('glide-mq')
export const nativeGlideMq = (await import(
  pathToFileURL(nativeEntry).href
)) as typeof import('glide-mq')
