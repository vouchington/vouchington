import { readFile } from 'node:fs/promises'
import { parseArgs } from 'node:util'
import { shutdownDataStoresForOneOffCommand } from '@data-stores/graceful-shutdown'
import { onFatalError } from '@modules/on-error'

async function main() {
  const {
    values: { agent, file, model, pin, expected },
  } = parseArgs({
    options: {
      agent: { type: 'string' },
      file: { type: 'string' },
      model: { type: 'string' },
      pin: { type: 'string' },
      expected: { type: 'string' },
    },
  })
  if (agent !== 'story-post' && agent !== 'autotagger-agent')
    throw new Error('Choose --agent story-post or --agent autotagger-agent')
  if ([file, model, pin, expected].every(value => value === undefined)) {
    const { getActiveAgentPrompt } = await import('@services/classifiers/agent-prompt')
    const { promptVersionId, selection } = await getActiveAgentPrompt(agent)
    return { promptVersionId, selection }
  }
  if (!expected || !file || !model || pin?.trim() === '')
    throw new Error('Supply --expected ID --file PATH --model CLASS [--pin VERSION]')
  const prompt = await readFile(file, 'utf8')
  const { publishAgentPrompt } = await import('@services/classifiers/publish-agent-prompt')
  return publishAgentPrompt({
    slug: agent,
    expectedId: expected,
    prompt,
    modelClass: model,
    modelVersion: pin ?? null,
  })
}
try {
  console.log(JSON.stringify(await main()))
} catch (err) {
  process.exitCode = 1
  onFatalError(err instanceof Error ? err : new Error(String(err), { cause: err }))
} finally {
  await shutdownDataStoresForOneOffCommand()
}
