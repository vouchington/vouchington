import onError from '@modules/on-error'
import { renderMarkdownToHtmlBatch } from './render.mts'

type RssFeedItem = { id: string; data: { markdown?: string } }
type ItemBody = { id: string; markdown: string }

// vurst refuses a batch over 10 MiB.
const BATCH_MAX_BYTES = 10 * 1024 * 1024

/**
 * Safe HTML of each item's body, by item id. Raw HTML in the Markdown is shown as text, unsafe
 * links are removed and images go through the image proxy. Items without a body are left out.
 */
export async function renderRssFeedItemContentHtml(
  items: Array<RssFeedItem | null>,
): Promise<Record<string, string>> {
  const batches = await Promise.all(batchesOf(items).map(renderBatch))
  return Object.fromEntries(batches.flat())
}

function batchesOf(items: Array<RssFeedItem | null>): ItemBody[][] {
  const batches: ItemBody[][] = []
  let bytes = Infinity
  for (const item of items) {
    if (!item) continue
    const { id, data } = item
    if (!data.markdown) continue
    const size = Buffer.byteLength(data.markdown)
    if (bytes + size > BATCH_MAX_BYTES) {
      batches.push([])
      bytes = 0
    }
    batches.at(-1)!.push({ id, markdown: data.markdown })
    bytes += size
  }
  return batches
}

async function renderBatch(batch: ItemBody[]): Promise<Array<[string, string]>> {
  try {
    const rendered = await renderMarkdownToHtmlBatch(batch.map(({ markdown }) => markdown))
    return batch.flatMap(({ id }, index) => (rendered[index] ? [[id, rendered[index]]] : []))
  } catch (err) {
    onError(err instanceof Error ? err : new Error(String(err)))
    return []
  }
}
