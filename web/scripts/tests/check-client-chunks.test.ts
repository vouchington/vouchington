import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { checkClientChunks } from './check-client-chunks.mts'

describe('checkClientChunks', () => {
  let directory: string
  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), 'client-chunks-'))
    mkdirSync(join(directory, 'nested'))
    return () => rmSync(directory, { recursive: true, force: true })
  })

  it('requires client scripts and ignores source maps', () => {
    writeFileSync(join(directory, 'app.js.map'), 'Ir al contenido principal')
    expect(() => checkClientChunks(directory)).toThrow('No client scripts')
    writeFileSync(join(directory, 'app.js'), 'console.log("app")')
    expect(() => checkClientChunks(directory)).not.toThrow()
  })

  it.each([
    'copy.extracted.example',
    'Ir al contenido principal',
    'Aller au contenu principal',
    'Ir para o conteúdo principal',
    'Skip to main content',
  ])('rejects bundled catalog text %s even in a small nested chunk', marker => {
    writeFileSync(join(directory, 'nested', 'dialog.js'), JSON.stringify(marker))
    expect(() => checkClientChunks(directory)).toThrow('dialog.js contains bundled UI messages')
  })

  it('limits decoded bytes even without catalog markers', () => {
    writeFileSync(join(directory, 'app.js'), 'é'.repeat(625_000))
    expect(() => checkClientChunks(directory)).toThrow('1250000 bytes')
  })
})
