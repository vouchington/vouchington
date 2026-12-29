import { execFile, execFileSync } from 'node:child_process'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { promisify } from 'node:util'

import { describe, expect, it, onTestFinished } from 'vitest'

async function tracePrefix() {
  const root = await mkdtemp(join(tmpdir(), 'checkout-phases-'))
  onTestFinished(() => rm(root, { recursive: true, force: true }))
  return join(root, 'checkout-2-')
}

async function report(...attempts: string[]) {
  const prefix = await tracePrefix()
  await Promise.all(attempts.map((trace, i) => writeFile(`${prefix}${i + 1}.trace`, trace)))
  return summarize(prefix)
}

function summarize(prefix: string) {
  return execFileSync('awk', ['-v', `prefix=${prefix}`, '-f', 'ci/checkout-phases.awk'], {
    encoding: 'utf8',
  })
}

describe('checkout phases', () => {
  it('observes completion with the runner Git and curl on a persistent connection', async () => {
    const prefix = await tracePrefix()
    const server = createServer((_request, response) => {
      response.setHeader('Content-Type', 'application/x-git-upload-pack-advertisement')
      response.end('001e# service=git-upload-pack\n00000000')
    })
    onTestFinished(() => {
      server.close()
    })
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject)
      server.listen(0, '127.0.0.1', resolve)
    })
    const address = server.address()
    if (!address || typeof address === 'string') throw new Error('Missing loopback port')
    const run = promisify(execFile)
    const git = await run('git', ['-C', dirname(prefix), '--version'])
    const curl = await run('curl', ['--version'])
    console.log('Checkout probe', git.stdout.trim(), 'curl', curl.stdout.split(' ')[1])
    await run(
      'git',
      [
        '-C',
        dirname(prefix),
        '-c',
        'protocol.version=0',
        'ls-remote',
        `http://127.0.0.1:${address.port}/repo`,
      ],
      {
        env: {
          ...process.env,
          NO_PROXY: '127.0.0.1',
          no_proxy: '127.0.0.1',
          GIT_TRACE_CURL: `${prefix}1.trace`,
          GIT_TRACE_CURL_NO_DATA: '1',
          GIT_TRACE_REDACT: '1',
        },
      },
    )
    expect(summarize(prefix)).toMatch(/info\/refs sent=[\d.]+ header=[\d.]+ done=[\d.]+/u)
  })

  it('prints only fixed labels and numbers across midnight and multiple requests', async () => {
    const output = await report(`23:59:59.000000 http.c:8 == Info: Trying secret.example
23:59:59.100000 http.c:8 => Send header, 100 bytes
23:59:59.100000 http.c:8 => Send header: GET /secret/info/refs?token=private HTTP/2
23:59:59.100000 http.c:8 => Send header: Authorization: Basic fake-secret
23:59:59.200000 http.c:8 <= Recv header, 10 bytes
23:59:59.300000 http.c:8 <= Recv header, 20 bytes
23:59:59.300000 http.c:8 <= Recv header: Set-Cookie: private
23:59:59.400000 http.c:8 <= Recv header: ::warning::secret
::error::secret
00:00:00.000000 http.c:8 == Info: Connection #103 to host secret.example:8443 left intact
00:00:01.000000 http.c:8 => Send header, 80 bytes
00:00:01.000000 http.c:8 => Send header: POST /secret/git-upload-pack HTTP/1.1
00:00:02.000000 http.c:8 <= Recv header, 20 bytes
00:00:03.000000 http.c:8 => Send header, 80 bytes
00:00:03.000000 http.c:8 => Send header: POST /secret/git-upload-pack HTTP/2
00:00:18.000000 http.c:8 == Info: private`)
    expect(output).toBe(`attempt=1 trying=0.000
attempt=1 info/refs sent=0.100 header=0.200 done=1.000
attempt=1 git-upload-pack sent=2.000 header=3.000 done=-1.000
attempt=1 git-upload-pack sent=4.000 header=-1.000 done=-1.000
attempt=1 last=19.000
attempt=2 last=-1.000
`)
  })

  it('distinguishes a low-speed abort and closure from completion', async () => {
    expect(
      await report(
        `12:00:00.000000 http.c:1 => Send header: POST /private/git-upload-pack HTTP/2
12:00:00.100000 http.c:1 <= Recv header, 20 bytes
12:00:00.200000 http.c:1 <= Recv header: Connection #0 left intact
12:00:15.000000 http.c:1 == Info: Operation too slow. secret
12:00:15.001000 http.c:1 == Info: closing connection #0
12:00:15.002000 http.c:1 == Info: Connection #0 to host private left intact`,
        `12:00:00.000000 http.c:1 => Send header: GET /private/info/refs HTTP/2
12:00:00.010000 http.c:1 == Info: Closing connection 42`,
      ),
    ).toBe(`attempt=1 git-upload-pack sent=0.000 header=0.100 done=-1.000
attempt=1 low_speed=15.000
attempt=1 closing=15.001
attempt=1 last=15.002
attempt=2 info/refs sent=0.000 header=-1.000 done=-1.000
attempt=2 closing=0.010
attempt=2 last=0.010
`)
  })

  it('keeps connection and TLS progress even without a request and resets each attempt', async () => {
    expect(
      await report(
        '12:00:00.000000 http.c:1 == Info: Trying secret',
        `12:01:00.000000 http.c:1 == Info: Connected to secret
12:01:01.000000 http.c:1 == Info: GnuTLS priority: private
12:01:02.000000 http.c:1 == Info: SSL connection using secret`,
      ),
    ).toBe(`attempt=1 trying=0.000
attempt=1 last=0.000
attempt=2 connected=0.000
attempt=2 tls=1.000
attempt=2 tls_connected=2.000
attempt=2 last=2.000
`)
  })
})
