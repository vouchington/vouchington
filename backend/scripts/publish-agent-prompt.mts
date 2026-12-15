import { readFile } from 'node:fs/promises'
import { parseArgs } from 'node:util'
import { shutdownDataStoresForOneOffCommand } from '@data-stores/graceful-shutdown'
import { getActiveAgentPrompt } from '@services/classifiers/agent-prompt'
import { publishAgentPrompt } from '@services/classifiers/publish-agent-prompt'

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
    const { promptVersionId, selection } = await getActiveAgentPrompt(agent)
    console.log(JSON.stringify({ promptVersionId, selection }))
    return
  }
  if (!expected || !file || !model || pin?.trim() === '')
    throw new Error('Supply --expected ID --file PATH --model CLASS [--pin VERSION]')
  const result = await publishAgentPrompt({
    slug: agent,
    expectedId: expected,
    prompt: await readFile(file, 'utf8'),
    modelClass: model,
    modelVersion: pin ?? null,
  })
  console.log(JSON.stringify(result))
}
try {
  await main()
} finally {
  await shutdownDataStoresForOneOffCommand()
}
