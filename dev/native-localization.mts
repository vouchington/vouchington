import { writeNativeResourceFiles } from '../ts-shared/ui-messages/native-resource-writer.mts'
import { generateNativeResourceFiles } from '../ts-shared/ui-messages/native-resources.mts'
import { assertNoEmDash, readCatalogRows, type CatalogRow } from './localization/no-em-dash.mts'
import { isAbsolute, resolve } from 'node:path'
import type { NativeConsumerManifestEntry } from '../ts-shared/ui-messages/native-consumer-manifest.mts'
import type { NativeCatalogs } from '../ts-shared/ui-messages/native-resource-catalog.mts'

type NativeLocalizationInputs = Readonly<{
  manifest?: readonly NativeConsumerManifestEntry[]
  catalogs?: NativeCatalogs
  catalogRows?: readonly CatalogRow[]
}>

async function runNativeLocalization(
  argv: readonly string[],
  inputs: NativeLocalizationInputs = {},
): Promise<void> {
  if (argv.length === 1 && argv[0] === '--validate') {
    generateNativeResourceFiles(inputs)
    assertNoEmDash(inputs.catalogRows ?? readCatalogRows())
    return
  }

  const { path: outputRoot, rest } = absolutePath(argv, '--output-root')
  const { path: consumerRoot, rest: args } = absolutePath(rest, '--consumer-root')
  const check = args.length === 1 && args[0] === '--check'
  if (!check && args.length !== 0) throw new Error(usage())
  if (outputRoot === undefined || consumerRoot === undefined) throw new Error(usage())
  await writeNativeResourceFiles({
    outputRoot,
    consumerRoot,
    check,
    ...inputs,
  })
}

export async function runNativeLocalizationCli(
  argv: readonly string[],
  inputs: NativeLocalizationInputs = {},
  isMain = import.meta.main,
): Promise<void> {
  if (!isMain) return
  await runNativeLocalization(argv, inputs)
}

function absolutePath(args: readonly string[], flag: string) {
  const index = args.indexOf(flag)
  if (index === -1) return { path: undefined, rest: args }
  const value = args[index + 1]
  if (value === undefined || value.trim() === '' || value.includes('\0') || !isAbsolute(value)) {
    throw new Error(usage())
  }
  const result = resolve(value)
  if (result === resolve('/')) throw new Error(`${flag} must not be the filesystem root`)
  return { path: result, rest: args.toSpliced(index, 2) }
}

function usage(): string {
  return (
    'Usage: node dev/native-localization.mts --validate\n' +
    'Usage: node dev/native-localization.mts --output-root <absolute-path> --consumer-root <absolute-path> [--check]'
  )
}

await runNativeLocalizationCli(process.argv.slice(2))
