import { Tokenizer } from 'htmlparser2'
import { replaceHtmlTags } from './replace-html-tags.mts'

const ignoreToken = () => undefined

/**
 * Tokenizes without building a tree. Text and attribute values are the raw source: entities are not
 * decoded. Text in a tag or comment that never ends goes to `onText` with any complete tags removed.
 */
export function* readFeedMarkup(
  input: string,
  target: 'outline' | 'img',
  onText?: (text: string) => void,
): Generator<ReadonlyMap<string, string>> {
  let attributes: Map<string, string> | undefined
  let name = ''
  let value = ''
  let textEnd = 0
  let consumedEnd = 0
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
        emitText(start, input.slice(start, end))
        textEnd = end
        consumedEnd = end
      },
      onattribentity: ignoreToken,
      ontextentity: ignoreToken,
      onclosetag(_start, end) {
        // Reported at the end of the name, before the `>` that may never come.
        const close = input.indexOf('>', end)
        if (close !== -1) consumedEnd = close + 1
      },
      oncomment: consumeToken,
      onprocessinginstruction: consumeToken,
      ondeclaration: consumeToken,
      oncdata: consumeToken,
      onend: ignoreToken,
      // Otherwise everything after a tag such as `<iframe />` or `<title>` is read as plain text.
      isInForeignContext: () => true,
    },
  )
  function emitText(start: number, text: string): void {
    if (start !== textEnd) onText?.(' ')
    onText?.(text)
  }
  function consumeToken(_start: number, end: number): void {
    consumedEnd = end
  }
  function finishTag(end: number): void {
    consumedEnd = end
    if (attributes) tokenizer.pause()
  }
  tokenizer.write(input)
  while (!tokenizer.running) {
    yield attributes!
    attributes = undefined
    tokenizer.resume()
  }
  // Not `tokenizer.end()`: it drops an unfinished tag or reports it as something else.
  const unfinished = input.indexOf('<', consumedEnd)
  if (unfinished !== -1) emitText(unfinished, replaceHtmlTags(input.slice(unfinished), ' '))
}
