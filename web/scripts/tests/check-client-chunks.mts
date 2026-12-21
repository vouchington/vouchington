import { globSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const directory = join(import.meta.dirname, '../../.next/static/chunks')
const chunks = globSync('**/*.js', { cwd: directory })
if (!chunks.length) throw new Error(`No client scripts found in ${directory}`)

// The skip link is shared by every route. Its translated text belongs in the
// backend bootstrap, even when the bundler splits the catalogs by locale.
const markers = [
  'copy.extracted.', // Raw catalog IDs never belong in client code.
  'Skip to main content',
  'Ir al contenido principal',
  'Aller au contenu principal',
  'Ir para o conteúdo principal',
]

for (const chunk of chunks) {
  const script = readFileSync(join(directory, chunk))
  const marker = markers.find(text => script.includes(text))
  if (marker) throw new Error(`${chunk} contains bundled UI messages (${marker})`)
  if (script.length >= 1_250_000) {
    throw new Error(`${chunk} is ${script.length} bytes. Keep client chunks below 1.25 MB.`)
  }
}
