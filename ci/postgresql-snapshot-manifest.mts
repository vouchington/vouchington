import { cp, mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import {
  describeGeneratedSnapshotFiles,
  type SnapshotIdentity,
  type SnapshotManifest,
} from './postgresql-snapshot-update-core.mts'
import {
  snapshotCatalogPath,
  snapshotJsonPath,
  snapshotMarkdownPath,
} from './postgresql-snapshot-paths.mts'

/** Copy the generated snapshot files from `source` into the artifact `target` and write its manifest. */
export async function writeSnapshotManifest(
  source: string,
  target: string,
  identity: SnapshotIdentity,
): Promise<void> {
  await mkdir(target, { recursive: true })
  await Promise.all([
    cp(join(source, snapshotJsonPath), join(target, 'schema.json'), { dereference: false }),
    cp(join(source, snapshotCatalogPath), join(target, 'no-mistakes-catalog.json'), {
      dereference: false,
    }),
    cp(join(source, snapshotMarkdownPath), join(target, 'markdown'), {
      recursive: true,
      dereference: false,
    }),
  ])
  const files = await describeGeneratedSnapshotFiles(target)
  const manifest: SnapshotManifest = { formatVersion: 1, ...identity, files }
  await writeFile(join(target, 'manifest.json'), `${JSON.stringify(manifest)}\n`)
}
