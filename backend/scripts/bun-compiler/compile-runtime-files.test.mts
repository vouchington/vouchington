import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, onTestFinished } from 'vitest'
import { sharpLibvipsDirs } from './compile-runtime-files.mts'

const platform = 'linux-x64'

function writePackage(dir: string, name: string, extra: object = {}): void {
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ name, ...extra }))
}

/** A pnpm-style store entry: sharp with its own libvips linked beside it. */
function storeSharp(root: string, sharpVersion: string, libvipsVersion: string): string {
  const store = join(root, 'node_modules/.pnpm')
  const libvips = join(
    store,
    `@img+sharp-libvips-${platform}@${libvipsVersion}/node_modules/@img/sharp-libvips-${platform}`,
  )
  writePackage(libvips, `@img/sharp-libvips-${platform}`, {
    exports: { './package': './package.json' },
  })
  const sharpModules = join(store, `sharp@${sharpVersion}/node_modules`)
  const sharp = join(sharpModules, 'sharp')
  writePackage(sharp, 'sharp', { main: 'index.js' })
  writeFileSync(join(sharp, 'index.js'), '')
  mkdirSync(join(sharpModules, '@img'), { recursive: true })
  symlinkSync(libvips, join(sharpModules, `@img/sharp-libvips-${platform}`))
  return sharp
}

function workspace(root: string, path: string, sharp: string): void {
  writePackage(join(root, path), path)
  mkdirSync(join(root, path, 'node_modules'), { recursive: true })
  symlinkSync(sharp, join(root, path, 'node_modules/sharp'))
}

function fixture(): string {
  const root = mkdtempSync(join(tmpdir(), 'voucha-libvips-'))
  onTestFinished(() => rmSync(root, { recursive: true, force: true }))
  return root
}

describe('sharpLibvipsDirs', () => {
  it("takes the libvips the workers' sharp links, not another copy in the store", () => {
    const root = fixture()
    const sharp = storeSharp(root, '0.35.6', '1.3.5')
    storeSharp(root, '0.35.5', '1.3.4')
    workspace(root, 'backend/workers/content-analysis', sharp)
    workspace(root, 'backend/workers/image-uploads', sharp)

    expect(sharpLibvipsDirs(platform, root)).toEqual([
      expect.stringMatching(/@img\+sharp-libvips-linux-x64@1\.3\.5\/.*\/lib$/),
    ])
  })

  it('reports each libvips when the workers resolve different sharp versions', () => {
    const root = fixture()
    workspace(root, 'backend/workers/content-analysis', storeSharp(root, '0.35.6', '1.3.5'))
    workspace(root, 'backend/workers/image-uploads', storeSharp(root, '0.35.5', '1.3.4'))

    expect(sharpLibvipsDirs(platform, root)).toHaveLength(2)
  })
})
