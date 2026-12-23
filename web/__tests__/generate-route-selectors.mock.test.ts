import { beforeEach, describe, expect, it, vi } from 'vitest'

const fs = vi.hoisted(() => ({
  existsSync: vi.fn<typeof import('node:fs').existsSync>(),
  readFileSync: vi.fn<typeof import('node:fs').readFileSync>(),
  renameSync: vi.fn<typeof import('node:fs').renameSync>(),
  writeFileSync: vi.fn<typeof import('node:fs').writeFileSync>(),
}))
// The command only uses these exports; Vitest cannot preserve readFileSync's overloads.
vi.mock(import('node:fs'), () => fs as unknown as typeof import('node:fs'))

const ROUTES = JSON.stringify([
  { consumer: 'web', pattern: 'web.chrome', alias: 'nav.home' },
  { consumer: 'web', pattern: '/copy', alias: 'copy.title' },
])

/** Stands in for the files on disk; `generated` is the current output, when there is one. */
function mockFiles(generated?: string) {
  fs.existsSync.mockReturnValue(generated !== undefined)
  fs.readFileSync.mockImplementation(path =>
    String(path).endsWith('routes.json') ? ROUTES : (generated ?? ''),
  )
}

async function generate() {
  vi.resetModules()
  await vi.importActual<typeof import('../generate-route-selectors.mts')>(
    '../generate-route-selectors.mts',
  )
}

describe('route selector build artifact command', () => {
  beforeEach(() => {
    vi.resetAllMocks()
  })

  it('writes a missing file beside its place and then moves it there', async () => {
    mockFiles()
    await generate()

    const [temporary, source] = fs.writeFileSync.mock.calls[0]!
    expect(source).toContain('"pattern":"/copy"')
    expect(temporary).not.toMatch(/generated\.mts$/)
    expect(fs.renameSync).toHaveBeenCalledExactlyOnceWith(
      temporary,
      expect.stringMatching(/lib\/i18n\/route-selectors\.generated\.mts$/),
    )
  })

  it('leaves a current file alone and replaces an old one', async () => {
    mockFiles('export const ROUTE_SELECTORS = []')
    await generate()
    expect(fs.renameSync).toHaveBeenCalledTimes(1)

    mockFiles(fs.writeFileSync.mock.calls[0]![1] as string)
    await generate()
    expect(fs.renameSync).toHaveBeenCalledTimes(1)
  })
})
