import { execFileSync } from 'node:child_process'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { describe, expect, it, onTestFinished } from 'vitest'

async function report(...attempts: string[]) {
  const root = await mkdtemp(join(tmpdir(), 'checkout-phases-'))
  onTestFinished(() => rm(root, { recursive: true, force: true }))
  const prefix = join(root, 'checkout-2-')
  await Promise.all(attempts.map((trace, i) => writeFile(`${prefix}${i + 1}.trace`, trace)))
  return execFileSync('awk', ['-v', `prefix=${prefix}`, '-f', 'ci/checkout-phases.awk'], {
    encoding: 'utf8',
  })
}

describe('checkout phases', () => {
  it('prints only fixed labels and numbers across midnight and multiple requests', async () => {
    const output = await report(`23:59:59.000000 http.c:8 == Info: Trying secret.example
23:59:59.100000 http.c:8 => Send header, 100 bytes
23:59:59.100000 http.c:8 => Send header: GET /secret/info/refs?token=private HTTP/2
23:59:59.100000 http.c:8 => Send header: Authorization: Basic fake-secret
23:59:59.200000 http.c:8 <= Recv header, 10 bytes
23:59:59.300000 http.c:8 <= Recv header, 20 bytes
23:59:59.300000 http.c:8 <= Recv header: Set-Cookie: private
23:59:59.400000 http.c:8 <= Recv data, 0000000005 bytes (0x05)
23:59:59.400000 http.c:8 <= Recv data: ::warning::secret
::error::secret
00:00:00.000000 http.c:8 <= Recv data, 12 bytes
00:00:01.000000 http.c:8 => Send header, 80 bytes
00:00:01.000000 http.c:8 => Send header: POST /secret/git-upload-pack HTTP/1.1
00:00:02.000000 http.c:8 <= Recv header, 20 bytes
00:00:03.000000 http.c:8 => Send header, 80 bytes
00:00:03.000000 http.c:8 => Send header: POST /secret/git-upload-pack HTTP/2
00:00:18.000000 http.c:8 == Info: private`)
    expect(output).toBe(`attempt=1 trying=0.000
attempt=1 info/refs sent=0.100 header=0.200 data=1.000 lines=2 bytes=17
attempt=1 git-upload-pack sent=2.000 header=3.000 data=-1.000 lines=-1 bytes=-1
attempt=1 git-upload-pack sent=4.000 header=-1.000 data=-1.000 lines=-1 bytes=-1
attempt=1 last=19.000
attempt=2 last=-1.000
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
