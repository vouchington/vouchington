import { Tokenizer } from 'htmlparser2'
import { replaceHtmlTags } from './replace-html-tags.mts'

const ignoreToken = () => undefined

const HIDDEN_ELEMENT_REGEX = /^(script|style)[\s/>]/i
const HIDDEN_ELEMENT_END_REGEX = /<\/(script|style)(?=[\s/>])/gi

function findLastHiddenEnds(input: string): ReadonlyMap<string, number> {
  const ends = new Map<string, number>()
  for (const match of input.matchAll(HIDDEN_ELEMENT_END_REGEX)) {
    ends.set(match[1].toLowerCase(), match.index)
  }
  return ends
}

/**
 * Tokenizes without building a tree. Text and attribute values are the raw source: entities are not
 * decoded. Text in a tag or comment that never ends goes to `onText` with any complete tags removed.
 * What is inside a `<script>` or `<style>` is skipped, unless the element never ends.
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
  let isHidden = false
  const lastHiddenEnds = findLastHiddenEnds(input)
  const tokenizer = new Tokenizer(
    { xmlMode: target === 'outline', decodeEntities: false },
    {
      onopentagname(start, end) {
        isHidden = startsHiddenElement(start)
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
      // HTML ignores the `/` of `<script />`, so what follows stays hidden.
      onselfclosingtag: finishTag,
      ontext(start, end) {
        if (!isHidden) {
          emitText(start, input.slice(start, end))
          textEnd = end
        }
        consumedEnd = end
      },
      onattribentity: ignoreToken,
      ontextentity: ignoreToken,
      onclosetag(_start, end) {
        isHidden = false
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
      // Called at the first letter of a tag's name.
      isInForeignContext: () => !startsHiddenElement(tokenizer['index'] as number),
    },
  )
  function startsHiddenElement(nameStart: number): boolean {
    const element = HIDDEN_ELEMENT_REGEX.exec(input.slice(nameStart, nameStart + 7))?.[1]
    return element !== undefined && nameStart < (lastHiddenEnds.get(element.toLowerCase()) ?? -1)
  }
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
