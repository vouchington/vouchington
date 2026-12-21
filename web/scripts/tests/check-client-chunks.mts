import { globSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

// The skip link is shared by every route. Its translated text belongs in the
// backend bootstrap, even when the bundler splits the catalogs by locale.
const markers = [
  'copy.extracted.', // Raw catalog IDs never belong in client code.
  'Skip to main content',
  'Ir al contenido principal',
  'Aller au contenu principal',
  'Ir para o conteúdo principal',
]

export function checkClientChunks(directory: string): void {
  const chunks = globSync('**/*.js', { cwd: directory })
  if (!chunks.length) throw new Error(`No client scripts found in ${directory}`)

  for (const chunk of chunks) {
    const script = readFileSync(join(directory, chunk))
    const marker = markers.find(text => script.includes(text))
    if (marker) throw new Error(`${chunk} contains bundled UI messages (${marker})`)
    if (script.length >= 1_250_000) {
      throw new Error(`${chunk} is ${script.length} bytes. Keep client chunks below 1.25 MB.`)
    }
  }
}

if (import.meta.main) checkClientChunks(join(import.meta.dirname, '../../.next/static/chunks'))
