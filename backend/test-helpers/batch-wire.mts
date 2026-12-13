export function wire(value: unknown) {
  const jsonl = Array.isArray(value)
  const body = jsonl ? value.map(row => JSON.stringify(row)).join('\n') : JSON.stringify(value)
  return {
    status: 200,
    statusText: 'OK',
    headers: new Array<[string, string]>([
      'content-type',
      jsonl ? 'application/jsonl' : 'application/json',
    ]),
    body: Buffer.from(body),
  }
}
