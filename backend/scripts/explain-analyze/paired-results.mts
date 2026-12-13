import {
  type PlanCapture,
  readPlanCaptureFile,
  writePlanCaptureFile,
} from '@vouchington/explain-plan'
import { readdirSync } from 'node:fs'
import { join } from 'node:path'

export async function writePairedResults(outputDir: string, capture: PlanCapture) {
  const timestamp = capture.created_at.replace(/[:.]/g, '-')
  const filePath = join(outputDir, `capture-${timestamp}.json`)
  await writePlanCaptureFile(filePath, capture)
  return filePath
}

export async function loadLatestPairedResults(outputDir: string) {
  let files: string[]
  try {
    files = readdirSync(outputDir)
      .filter(file => file.startsWith('capture-') && file.endsWith('.json'))
      .toSorted()
      .toReversed()
  } catch {
    throw new Error(`No output directory found at ${outputDir}. Run explain:run first.`)
  }
  const latest = files[0]
  if (!latest) throw new Error('No result files found. Run explain:run first.')
  const filePath = join(outputDir, latest)
  const capture = await readPlanCaptureFile(filePath)
  if (capture.passes.length !== 2) throw new Error(`Expected two EXPLAIN passes at ${filePath}`)
  return { filePath, capture }
}
