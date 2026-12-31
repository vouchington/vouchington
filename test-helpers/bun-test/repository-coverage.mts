import { readFileSync, writeFileSync } from 'node:fs'

// Bun reports every file a test loads, even a temporary one outside the repository. The coverage
// check rejects a whole report that names a path outside its root, so drop those records.
export function keepRepositoryCoverage(lcovFile: string) {
  const source = readFileSync(lcovFile, 'utf8')
  const external = /^SF:(?:\.\.\/|\/)/m
  if (!external.test(source)) return
  const records = source.split(/(?<=^end_of_record\n)/m)
  writeFileSync(lcovFile, records.filter(record => !external.test(record)).join(''))
}
