/** Whether a URL is served by the page at this route pattern. A slug may replace an id. */
export function isRoutePath(pathname: string, pattern: string): boolean {
  const expected = pattern.split('/')
  const actual = pathname.split('/')
  return (
    actual.length === expected.length &&
    expected.every((part, index) => part.startsWith('[') || part === actual[index])
  )
}
