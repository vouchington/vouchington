// Bun's network guard requires every destination to be checked separately.
// Follow only safe reads, without forwarding Worker credentials to another origin.
export async function followWorkerRedirects(
  workerOrigin: string,
  url: URL,
  method: string,
  redirect: RequestRedirect | undefined,
  request: (target: URL, mode: RequestRedirect | undefined) => Promise<Response>,
): Promise<Response> {
  if ((method !== 'GET' && method !== 'HEAD') || (redirect ?? 'follow') !== 'follow') {
    return request(url, redirect)
  }
  const origin = new URL(workerOrigin).origin
  const follow = async (target: URL, remaining: number): Promise<Response> => {
    const response = await request(target, 'manual')
    const location = response.headers.get('location')
    if (location === null || ![301, 302, 303, 307, 308].includes(response.status)) return response
    await response.body?.cancel()
    if (remaining === 0) throw new Error('Too many Worker redirects')
    const next = new URL(location, target)
    if (next.origin !== origin) throw new Error('Redirect outside the Worker origin')
    return follow(next, remaining - 1)
  }
  return follow(url, 20)
}
