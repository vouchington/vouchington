import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { once } from 'node:events'
import { appendFile } from 'node:fs/promises'
import { promisify } from 'node:util'
import { withLocalExplainLock } from '../local-explain-lock.mts'

const [lockPath, eventPath, role] = process.argv.slice(2)
assert.ok(lockPath && eventPath && role)

await withLocalExplainLock(async () => {
  await appendFile(eventPath, `${role} acquired\n`)
  if (role === 'nested') return
  if (role === 'holder') {
    await promisify(execFile)(
      process.execPath,
      [import.meta.filename, lockPath, eventPath, 'nested'],
      { timeout: 2_000 },
    )
  }
  const release = once(process.stdin, 'end')
  process.stdin.resume()
  process.stdout.write('acquired\n')
  await release
  await appendFile(eventPath, `${role} releasing\n`)
}, lockPath)
