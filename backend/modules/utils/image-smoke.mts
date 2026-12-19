import '@valkey/valkey-glide' // Exercise an embedded native addon without opening a connection.
import { existsSync, accessSync, constants, readdirSync } from 'node:fs'
import { join } from 'node:path'

// Executed in the running image so it observes the serving process's extracted addons.
export function checkImageRuntime(libraryDirectory = '/app/backend/lib'): void {
  const root = process.env.TMPDIR
  if (process.getuid?.() !== 65532) throw new Error('not uid 65532')
  if (!root) throw new Error('TMPDIR must point at writable ephemeral storage')
  accessSync(root, constants.W_OK)
  // A JIT executable extracts each addon as `.bun-<uid>-<hash>.node`. An `aot` executable that
  // embeds addons with sibling libraries (worker-cpu's sharp and libvips) extracts them under a
  // `.bun-<uid>-<hash>/` directory that mirrors their embedded paths.
  const addons: string[] = []
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    if (!entry.name.startsWith('.bun-65532-')) continue
    const names = entry.isDirectory()
      ? readdirSync(join(root, entry.name), { recursive: true, encoding: 'utf8' })
      : [entry.name]
    addons.push(...names.filter(name => name.endsWith('.node')))
  }
  if (addons.length === 0) throw new Error(`no embedded native addon extracted to ${root}`)
  if (process.argv[2] === 'io') {
    const libraries = existsSync(libraryDirectory)
      ? readdirSync(libraryDirectory).toSorted().join(' ')
      : ''
    if (libraries) {
      throw new Error(`IO image ships shared libraries: ${libraries}`)
    }
  } else if (process.argv[2] !== undefined) {
    throw new Error('image-smoke.mts accepts only the optional io check')
  }
  console.log(`✓ ${addons.length} native addons extracted to ${root} as uid 65532`)
}
