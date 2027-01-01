import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'

/** Replaces a generated file only when its content changed. */
export function writeGeneratedFile(output: string, source: string): void {
  if (existsSync(output) && readFileSync(output, 'utf8') === source) return
  // Test runs and builds can start at the same time, so none may see a half-written file.
  const temporary = `${output}.${process.pid}.tmp`
  writeFileSync(temporary, source)
  renameSync(temporary, output)
}
