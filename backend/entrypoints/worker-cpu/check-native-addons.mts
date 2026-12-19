// One-off worker-cpu image command that runs the native code a worker only loads or uses on first
// use: vurst-ai opens ONNX Runtime (ORT_DYLIB_PATH) at its first inference, and sharp runs libvips
// only when it processes an image. The ahead-of-time executable runs both under its W^X memory.
import { shutdownDataStoresForOneOffCommand } from '@data-stores/graceful-shutdown'
import { detectAiGeneratedModeration } from '@workers/ai-agents/processors/ai-generated-content'
import { computeStaydownDhash } from '@workers/content-analysis/processors/staydown-dhash'

/* v8 ignore start -- process entrypoint exercised through the backend image smoke tests. */
// Eight vertical stripes, so the 9x8 dHash has enough set bits to be non-null.
const STRIPES_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64">
<rect x="0" width="8" height="64"/><rect x="16" width="8" height="64"/>
<rect x="32" width="8" height="64"/><rect x="48" width="8" height="64"/>
</svg>`

try {
  const result = await detectAiGeneratedModeration(
    'A short paragraph about a weekend hike along the river with friends.',
    { confidenceThreshold: 0.5 },
  )
  console.log(`✓ vurst-ai inference ran (${result.detector} ${result.detector_model_version})`)
  const dhash = await computeStaydownDhash(Buffer.from(STRIPES_SVG))
  if (dhash === null) throw new Error('sharp returned no dHash for the striped image')
  console.log(`✓ sharp image processing ran (dHash ${dhash})`)
} finally {
  await shutdownDataStoresForOneOffCommand()
}
/* v8 ignore stop */
