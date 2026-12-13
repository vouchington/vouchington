import { describe, expect, it } from 'vitest'
import { checkDependencyLicensePolicy } from './index.mts'
import { dependencyLicensePolicy } from './policy.mts'

describe('dependencyLicensePolicy', () => {
  it('accepts the known aliases, permissive alternatives and audited sharp packages', async () => {
    const sharp = dependencyLicensePolicy.exceptions.find(
      entry => entry.license === 'LGPL-3.0-or-later',
    )
    expect(sharp?.packages).toHaveLength(14)
    const result = await audit({
      'SIL OPEN FONT LICENSE': 'geist',
      'FSL-1.1-Apache-2.0': 'sentry',
      'FSL-1.1-ALv2': 'other-fsl-package',
      '(MIT OR GPL-3.0)': 'deprecated-alternative',
      'GPL-3.0+ OR MIT': 'deprecated-plus-alternative',
      'GPL-3.0-only OR Apache-2.0': 'dual',
      'LGPL-3.0-or-later': '@img/sharp-win32-x64',
      'MIT AND LGPL-3.0-or-later': '@img/sharp-libvips-linux-x64',
    })
    expect(result.errors).toEqual([])
  })

  it('rejects unaudited licenses and packages, unknowns and custom references even in alternatives', async () => {
    const denied = {
      'LGPL-3.0-or-later': '@img/sharp-libvips-future-platform',
      'LGPL-2.1-or-later': '@img/sharp-libvips-linux-x64',
      'MIT AND GPL-3.0-only': 'copyleft-lib',
      'MIT OR LicenseRef-private': 'custom-lib',
      'DocumentRef-doc:LicenseRef-private': 'document-lib',
      'MPL-2.0+': 'future-mpl',
      'MPL-2.0 WITH Classpath-exception-2.0': 'modified-mpl',
      'LGPL-3.0-or-later WITH Classpath-exception-2.0': '@img/sharp-win32-x64',
      'LGPL-3.0+': '@img/sharp-win32-arm64',
      'LGPL-3.0-only+': '@img/sharp-wasm32',
      'MIT AND LGPL-3.0+': '@img/sharp-win32-ia32',
      'MIT WITH AdditionRef-private': 'custom-terms',
      'MIT WITH AdditionRef-private OR MIT': 'custom-alternative',
      'MIT WITH DocumentRef-doc:AdditionRef-private': 'custom-document',
      'GPL-3.0+': 'deprecated-copyleft',
      Unknown: 'unknown-lib',
      'not spdx': 'malformed-lib',
    }
    const { errors } = await audit(denied)
    expect(errors).toHaveLength(Object.keys(denied).length)
    for (const name of Object.values(denied)) expect(errors.join('\n')).toContain(name)
  })
})

function audit(packages: Record<string, string>) {
  return checkDependencyLicensePolicy(
    {
      isInsideGitRepo: true,
      readTrackedFile: () => null,
      repoRoot: '/repo',
      trackedFileSet: new Set<string>(),
      trackedFiles: [],
    },
    {
      collectPnpmLicenseReport: () =>
        Object.fromEntries(
          Object.entries(packages).map(([license, name]) => [license, [{ name }]]),
        ),
    },
  )
}
