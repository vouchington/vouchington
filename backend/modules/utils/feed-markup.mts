import { Tokenizer } from 'htmlparser2'

function ignoreToken(): undefined {
  return undefined
}

// Tokenize without building a tree. Callers decode entities after selecting fields.
export function* readFeedMarkup(
  input: string,
  target: 'outline' | 'img',
  onText?: (text: string) => void,
): Generator<ReadonlyMap<string, string>> {
  let attributes: Map<string, string> | undefined
  let name = ''
  let value = ''
  let textEnd = 0
  const tokenizer = new Tokenizer(
    { xmlMode: target === 'outline', decodeEntities: false },
    {
      onopentagname(start, end) {
        attributes = input.slice(start, end).toLowerCase() === target ? new Map() : undefined
      },
      onattribname(start, end) {
        if (!attributes) return
        name = input.slice(start, end).toLowerCase()
        value = ''
      },
      onattribdata(start, end) {
        if (attributes) value += input.slice(start, end)
      },
      onattribend() {
        if (attributes && !attributes.has(name)) attributes.set(name, value)
      },
      onopentagend: finishTag,
      onselfclosingtag: finishTag,
      ontext(start, end) {
        if (start !== textEnd) onText?.(' ')
        onText?.(input.slice(start, end))
        textEnd = end
      },
      onattribentity: ignoreToken,
      ontextentity: ignoreToken,
      onclosetag: ignoreToken,
      oncomment: ignoreToken,
      onprocessinginstruction: ignoreToken,
      ondeclaration: ignoreToken,
      oncdata: ignoreToken,
      onend: ignoreToken,
    },
  )
  function finishTag(): void {
    if (attributes) tokenizer.pause()
  }
  tokenizer.write(input)
  while (!tokenizer.running) {
    yield attributes!
    attributes = undefined
    tokenizer.resume()
  }
  tokenizer.end()
}
