import assert from 'node:assert/strict'
import { once } from 'node:events'
import { appendFile } from 'node:fs/promises'
import { withLocalExplainLock } from '../local-explain-lock.mts'

const [lockPath, eventPath, role] = process.argv.slice(2)
assert.ok(lockPath && eventPath && role)

await withLocalExplainLock(async () => {
  await appendFile(eventPath, `${role} acquired\n`)
  const release = once(process.stdin, 'end')
  process.stdin.resume()
  process.stdout.write('acquired\n')
  await release
  await appendFile(eventPath, `${role} releasing\n`)
}, lockPath)
