import { expect, type Page } from '../../helpers/test.mts'

export async function typeTagSearch(page: Page, kind: 'topic' | 'url', query: string) {
  const input =
    kind === 'topic'
      ? page.getByTestId('tag-autocomplete-input-topic')
      : page.getByTestId('tag-autocomplete-input-url')
  // AddTagForm hydrates after the shell. pressSequentially sends keys even if focus fails.
  await expect(input).toBeEditable()
  await input.pressSequentially(query)
}
